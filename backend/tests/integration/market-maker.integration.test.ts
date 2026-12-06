import { describe, it, expect, beforeEach, afterAll } from "vitest";
import {
  AssetType,
  MarketStatus,
  OrderSide,
  OrderStatus,
  Prisma,
  UserStatus,
} from "@prisma/client";
import prisma from "../../src/config/prisma.js";
import { resetTestDatabase } from "./helpers/db-reset.js";
import { depositService } from "../../src/modules/deposit/deposit.service.js";
import { orderService } from "../../src/modules/order/order.service.js";
import { tradeService } from "../../src/modules/trade/trade.service.js";
import { walletReconciliationService } from "../../src/modules/wallet/wallet.reconciliation.js";
import { loadMarketMakerConfig } from "../../src/modules/market-maker/market-maker.config.js";
import { MarketMakerWorker } from "../../src/modules/market-maker/market-maker.worker.js";
import type { PriceOracle, TickerSnapshot } from "../../src/modules/market-data/price-oracle.interface.js";

class StubOracle implements PriceOracle {
  public quote: TickerSnapshot | null = null;

  start(): void { }
  async stop(): Promise<void> { }
  getTicker(): TickerSnapshot | null {
    return this.quote;
  }
}

describe("MarketMakerWorker (Real PostgreSQL sikka_test)", () => {
  let botUserId: string;
  let humanUserId: string;
  let stubOracle: StubOracle;
  let nowMs = 1_000_000;

  beforeEach(async () => {
    await resetTestDatabase();
    nowMs = 1_000_000;
    stubOracle = new StubOracle();
    stubOracle.quote = {
      externalSymbol: "BTCUSDT",
      bestBid: new Prisma.Decimal("59999"),
      bestAsk: new Prisma.Decimal("60001"),
      bestBidQty: new Prisma.Decimal("2"),
      bestAskQty: new Prisma.Decimal("2"),
      midPrice: new Prisma.Decimal("60000"),
      spread: new Prisma.Decimal("2"),
      spreadBps: new Prisma.Decimal("0.33"),
      exchangeUpdateId: 1,
      receivedAt: nowMs,
      isStale: false,
      source: "BINANCE_ORACLE",
    };

    await prisma.asset.create({
      data: {
        symbol: "BTC",
        name: "Bitcoin",
        type: AssetType.CRYPTO,
        precision: 8,
        minDeposit: new Prisma.Decimal("0.0001"),
        minWithdrawal: new Prisma.Decimal("0.0005"),
        isActive: true,
      },
    });

    await prisma.asset.create({
      data: {
        symbol: "USDT",
        name: "Tether USD",
        type: AssetType.CRYPTO,
        precision: 6,
        minDeposit: new Prisma.Decimal("10"),
        minWithdrawal: new Prisma.Decimal("10"),
        isActive: true,
      },
    });

    const btc = await prisma.asset.findUniqueOrThrow({ where: { symbol: "BTC" } });
    const usdt = await prisma.asset.findUniqueOrThrow({ where: { symbol: "USDT" } });

    await prisma.market.create({
      data: {
        symbol: "BTC_USDT",
        baseAssetId: btc.id,
        quoteAssetId: usdt.id,
        status: MarketStatus.TRADING,
        tickSize: new Prisma.Decimal("0.01"),
        stepSize: new Prisma.Decimal("0.00001"),
        minQty: new Prisma.Decimal("0.0001"),
        minNotional: new Prisma.Decimal("10"),
        makerFeeRate: new Prisma.Decimal("0.001"),
        takerFeeRate: new Prisma.Decimal("0.001"),
        externalSymbol: "BTCUSDT",
      },
    });

    const bot = await prisma.user.create({
      data: {
        email: "mm-bot@sikka.internal",
        passwordHash: "disabled-hash",
        status: UserStatus.ACTIVE,
      },
    });
    botUserId = bot.id;

    const human = await prisma.user.create({
      data: {
        email: "human@sikka.test",
        passwordHash: "hashed-password",
        status: UserStatus.ACTIVE,
      },
    });
    humanUserId = human.id;

    await depositService.createDeposit({
      userId: botUserId,
      assetSymbol: "BTC",
      amount: "10",
      idempotencyKey: "mm-btc-seed",
    });
    await depositService.createDeposit({
      userId: botUserId,
      assetSymbol: "USDT",
      amount: "500000",
      idempotencyKey: "mm-usdt-seed",
    });
    await depositService.createDeposit({
      userId: humanUserId,
      assetSymbol: "USDT",
      amount: "50000",
      idempotencyKey: "human-usdt-seed",
    });
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  function makeWorker() {
    const cfg = loadMarketMakerConfig({ ENABLE_MARKET_MAKER: "true" });
    return new MarketMakerWorker({
      config: cfg,
      oracle: stubOracle,
      nowFn: () => nowMs,
    });
  }

  it("1. Live Liquidity + Human Fill: posts multi-level bids/asks and settles a crossing human BUY with zero drift", async () => {
    const worker = makeWorker();
    await worker.runCycle("BTC_USDT");

    const { snapshot } = await tradeService.getOrderBook("BTC_USDT", 20);
    expect(snapshot.bids.length).toBe(4);
    expect(snapshot.asks.length).toBe(4);

    // Lowest ask is level 0 (+0.05% above 60000 -> 60030.00)
    const bestAskPrice = snapshot.asks[0]![0];
    expect(bestAskPrice).toBe("60030");

    const humanBuy = await orderService.placeLimitOrder({
      userId: humanUserId,
      marketSymbol: "BTC_USDT",
      side: OrderSide.BUY,
      price: bestAskPrice,
      quantity: "0.01000",
      idempotencyKey: "human-buy-against-mm",
    });

    expect(humanBuy.order.status).toBe(OrderStatus.FILLED);
    expect(await prisma.trade.count()).toBe(1);
    expect(await walletReconciliationService.findMismatchedWallets()).toEqual([]);
  });

  it("2. Stale Oracle Kill-Switch: cancels all open bot quotes and unlocks bot wallet balances when ticker goes stale", async () => {
    const worker = makeWorker();
    await worker.runCycle("BTC_USDT");

    let botWallets = await prisma.wallet.findMany({ where: { userId: botUserId } });
    expect(botWallets.every((w) => w.locked.gt(0))).toBe(true);

    // Flip oracle snapshot stale and advance time
    nowMs += 20_000;
    stubOracle.quote = { ...stubOracle.quote!, isStale: true };

    await worker.runCycle("BTC_USDT");

    const remainingActive = await prisma.order.count({
      where: {
        userId: botUserId,
        status: { in: [OrderStatus.OPEN, OrderStatus.PARTIALLY_FILLED] },
      },
    });
    expect(remainingActive).toBe(0);

    const { snapshot } = await tradeService.getOrderBook("BTC_USDT", 20);
    expect(snapshot.bids).toEqual([]);
    expect(snapshot.asks).toEqual([]);

    botWallets = await prisma.wallet.findMany({ where: { userId: botUserId } });
    expect(botWallets.every((w) => w.locked.isZero())).toBe(true);
    expect(await walletReconciliationService.findMismatchedWallets()).toEqual([]);
  });
});

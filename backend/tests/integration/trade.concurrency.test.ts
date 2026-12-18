import { describe, it, expect, beforeEach, afterAll } from "vitest";
import {
  AssetType,
  MarketStatus,
  OrderSide,
  OrderStatus,
  Prisma,
  UserStatus,
  WalletScope,
} from "@prisma/client";
import prisma from "../../src/config/prisma.js";
import { resetTestDatabase } from "./helpers/db-reset.js";
import { depositService } from "../../src/modules/deposit/deposit.service.js";
import { orderService } from "../../src/modules/order/order.service.js";
import { bookRegistry } from "../../src/modules/matching/book-registry.js";
import { tradeService } from "../../src/modules/trade/trade.service.js";
import { walletReconciliationService } from "../../src/modules/wallet/wallet.reconciliation.js";
import { ConflictError } from "../../src/utils/errors.js";

describe("Matching & Trade Settlement (Real PostgreSQL sikka_test)", () => {
  let marketId: string;
  let btcAssetId: string;
  let usdtAssetId: string;

  async function createTrader(email: string) {
    return prisma.user.create({
      data: {
        email,
        passwordHash: "hashed-password",
        status: UserStatus.ACTIVE,
      },
    });
  }

  beforeEach(async () => {
    await resetTestDatabase();

    const btc = await prisma.asset.create({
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
    btcAssetId = btc.id;

    const usdt = await prisma.asset.create({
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
    usdtAssetId = usdt.id;

    const market = await prisma.market.create({
      data: {
        symbol: "BTC_USDT",
        baseAssetId: btcAssetId,
        quoteAssetId: usdtAssetId,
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
    marketId = market.id;
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  it("1. Price-Improvement Settlement + Zero Drift across all 5 wallets", async () => {
    const seller = await createTrader("seller@sikka.test");
    const buyer = await createTrader("buyer@sikka.test");

    await depositService.createDeposit({
      userId: seller.id,
      assetSymbol: "BTC",
      amount: "1.0",
      idempotencyKey: "seed-seller-btc",
    });
    await depositService.createDeposit({
      userId: buyer.id,
      assetSymbol: "USDT",
      amount: "10000.00",
      idempotencyKey: "seed-buyer-usdt",
    });

    const sellOrder = await orderService.placeLimitOrder({
      userId: seller.id,
      marketSymbol: "BTC_USDT",
      side: OrderSide.SELL,
      price: "60000.00",
      quantity: "0.10000",
      idempotencyKey: "sell-60k",
    });
    expect(sellOrder.order.status).toBe(OrderStatus.OPEN);

    const buyOrder = await orderService.placeLimitOrder({
      userId: buyer.id,
      marketSymbol: "BTC_USDT",
      side: OrderSide.BUY,
      price: "62000.00",
      quantity: "0.10000",
      idempotencyKey: "buy-62k",
    });
    expect(buyOrder.order.status).toBe(OrderStatus.FILLED);
    expect(buyOrder.order.remainingLockedAmount.isZero()).toBe(true);

    // Trade executed at maker's price (60,000) with 6 USDT fee per side
    const trades = await prisma.trade.findMany();
    expect(trades).toHaveLength(1);
    expect(trades[0]!.price.equals(new Prisma.Decimal("60000"))).toBe(true);
    expect(trades[0]!.quoteAmount.equals(new Prisma.Decimal("6000"))).toBe(true);
    expect(trades[0]!.buyerFee.equals(new Prisma.Decimal("6"))).toBe(true);
    expect(trades[0]!.sellerFee.equals(new Prisma.Decimal("6"))).toBe(true);

    // Buyer: +0.1 BTC, 3994 USDT available, 0 USDT locked (excess 200.20 refunded)
    const buyerBtc = await prisma.wallet.findUniqueOrThrow({
      where: {
        userId_assetId_scope: { userId: buyer.id, assetId: btcAssetId, scope: WalletScope.STANDARD },
      },
    });
    const buyerUsdt = await prisma.wallet.findUniqueOrThrow({
      where: {
        userId_assetId_scope: { userId: buyer.id, assetId: usdtAssetId, scope: WalletScope.STANDARD },
      },
    });
    expect(buyerBtc.available.equals(new Prisma.Decimal("0.1"))).toBe(true);
    expect(buyerUsdt.available.equals(new Prisma.Decimal("3994"))).toBe(true);
    expect(buyerUsdt.locked.isZero()).toBe(true);

    // Seller: 0.9 BTC available, 0 BTC locked, 5994 USDT available
    const sellerBtc = await prisma.wallet.findUniqueOrThrow({
      where: {
        userId_assetId_scope: { userId: seller.id, assetId: btcAssetId, scope: WalletScope.STANDARD },
      },
    });
    const sellerUsdt = await prisma.wallet.findUniqueOrThrow({
      where: {
        userId_assetId_scope: { userId: seller.id, assetId: usdtAssetId, scope: WalletScope.STANDARD },
      },
    });
    expect(sellerBtc.available.equals(new Prisma.Decimal("0.9"))).toBe(true);
    expect(sellerBtc.locked.isZero()).toBe(true);
    expect(sellerUsdt.available.equals(new Prisma.Decimal("5994"))).toBe(true);

    // Exchange Fee Wallet: +12 USDT
    const feeUser = await prisma.user.findUniqueOrThrow({ where: { email: "fees@sikka.internal" } });
    const feeUsdt = await prisma.wallet.findUniqueOrThrow({
      where: {
        userId_assetId_scope: {
          userId: feeUser.id,
          assetId: usdtAssetId,
          scope: WalletScope.STANDARD,
        },
      },
    });
    expect(feeUsdt.available.equals(new Prisma.Decimal("12"))).toBe(true);

    // Reconcile all 5 wallets individually + globally
    for (const w of [buyerBtc, buyerUsdt, sellerBtc, sellerUsdt, feeUsdt]) {
      const report = await walletReconciliationService.reconcileWallet(w.id);
      expect(report.isBalanced).toBe(true);
    }
    expect(await walletReconciliationService.findMismatchedWallets()).toEqual([]);
  });

  it("2. Cancel-vs-Fill Race: either trade settles cleanly OR cancel succeeds, never both", async () => {
    const seller = await createTrader("race-seller@sikka.test");
    const buyer = await createTrader("race-buyer@sikka.test");

    await depositService.createDeposit({
      userId: seller.id,
      assetSymbol: "BTC",
      amount: "1.0",
      idempotencyKey: "race-seed-btc",
    });
    await depositService.createDeposit({
      userId: buyer.id,
      assetSymbol: "USDT",
      amount: "30000.00",
      idempotencyKey: "race-seed-usdt",
    });

    const restingSell = await orderService.placeLimitOrder({
      userId: seller.id,
      marketSymbol: "BTC_USDT",
      side: OrderSide.SELL,
      price: "50000.00",
      quantity: "0.50000",
      idempotencyKey: "race-sell-order",
    });

    const [cancelOutcome, buyOutcome] = await Promise.allSettled([
      orderService.cancelOrder(seller.id, restingSell.order.id),
      orderService.placeLimitOrder({
        userId: buyer.id,
        marketSymbol: "BTC_USDT",
        side: OrderSide.BUY,
        price: "50000.00",
        quantity: "0.50000",
        idempotencyKey: "race-buy-order",
      }),
    ]);

    expect(buyOutcome.status).toBe("fulfilled");
    const tradeCount = await prisma.trade.count();
    const finalSell = await prisma.order.findUniqueOrThrow({ where: { id: restingSell.order.id } });

    if (cancelOutcome.status === "fulfilled") {
      expect(finalSell.status).toBe(OrderStatus.CANCELLED);
      expect(tradeCount).toBe(0);
    } else {
      expect(cancelOutcome.reason).toBeInstanceOf(ConflictError);
      expect(finalSell.status).toBe(OrderStatus.FILLED);
      expect(tradeCount).toBe(1);
    }

    expect(await walletReconciliationService.findMismatchedWallets()).toEqual([]);
  });

  it("3. Deadlock Stress Test (10 crossing orders) + Crash Recovery (hydrateBooks)", async () => {
    const traders = await Promise.all(
      Array.from({ length: 4 }, (_, i) => createTrader(`stress-${i}@sikka.test`)),
    );

    await Promise.all(
      traders.flatMap((t, i) => [
        depositService.createDeposit({
          userId: t.id,
          assetSymbol: "BTC",
          amount: "5.0",
          idempotencyKey: `stress-btc-${i}`,
        }),
        depositService.createDeposit({
          userId: t.id,
          assetSymbol: "USDT",
          amount: "100000.00",
          idempotencyKey: `stress-usdt-${i}`,
        }),
      ]),
    );

    // Fire 10 overlapping crossing orders concurrently across 4 traders -> zero 40P01 deadlocks
    const stressResults = await Promise.all(
      Array.from({ length: 10 }, (_, i) => {
        const trader = traders[i % traders.length]!;
        const isBuy = i % 2 === 0;
        return orderService.placeLimitOrder({
          userId: trader.id,
          marketSymbol: "BTC_USDT",
          side: isBuy ? OrderSide.BUY : OrderSide.SELL,
          price: isBuy ? "50500.00" : "50000.00",
          quantity: "0.10000",
          idempotencyKey: `stress-ord-${i}`,
        });
      }),
    );
    expect(stressResults).toHaveLength(10);
    expect(await walletReconciliationService.findMismatchedWallets()).toEqual([]);

    // Place resting non-crossing orders, snapshot book, simulate restart, and re-hydrate
    await orderService.placeLimitOrder({
      userId: traders[0]!.id,
      marketSymbol: "BTC_USDT",
      side: OrderSide.BUY,
      price: "48000.00",
      quantity: "0.25000",
      idempotencyKey: "hydrate-bid",
    });
    await orderService.placeLimitOrder({
      userId: traders[1]!.id,
      marketSymbol: "BTC_USDT",
      side: OrderSide.SELL,
      price: "52000.00",
      quantity: "0.35000",
      idempotencyKey: "hydrate-ask",
    });

    const preWipe = bookRegistry.getSnapshot(marketId, 20);
    expect(preWipe.bids).toContainEqual(["48000", "0.25"]);
    expect(preWipe.asks).toContainEqual(["52000", "0.35"]);

    bookRegistry.clearAll();
    expect(bookRegistry.getSnapshot(marketId, 20)).toEqual({
      marketId,
      bids: [],
      asks: [],
      lastSequence: "0",
    });

    await tradeService.hydrateBooks();
    expect(bookRegistry.getSnapshot(marketId, 20)).toEqual(preWipe);
    expect(await walletReconciliationService.findMismatchedWallets()).toEqual([]);
  });
});

import { describe, it, expect, vi, beforeEach } from "vitest";
import { MarketStatus, OrderSide, Prisma, WalletScope } from "@prisma/client";

const mockOrderRepository = vi.hoisted(() => ({
  findMarketBySymbol: vi.fn(),
}));

const mockOrderService = vi.hoisted(() => ({
  getUserOrders: vi.fn(),
  cancelOrder: vi.fn(),
  placeLimitOrder: vi.fn(),
}));

const mockWalletService = vi.hoisted(() => ({
  getUserWallets: vi.fn(),
}));

vi.mock("../../order/order.repository.js", () => ({
  orderRepository: mockOrderRepository,
}));

vi.mock("../../order/order.service.js", () => ({
  orderService: mockOrderService,
}));

vi.mock("../../wallet/wallet.service.js", () => ({
  walletService: mockWalletService,
}));

import { MarketMakerWorker } from "../market-maker.worker.js";
import type { PriceOracle } from "../../market-data/price-oracle.interface.js";
import type { MarketMakerConfig } from "../market-maker.types.js";

describe("MarketMakerWorker restart bootId idempotency", () => {
  beforeEach(() => {
    vi.clearAllMocks();

    mockOrderRepository.findMarketBySymbol.mockResolvedValue({
      id: "mkt-btc-vusd",
      symbol: "BTC_VUSD",
      scope: WalletScope.DEMO,
      baseAssetId: "asset-btc",
      quoteAssetId: "asset-vusd",
      status: MarketStatus.TRADING,
      tickSize: new Prisma.Decimal("0.01"),
      stepSize: new Prisma.Decimal("0.0001"),
      minQty: new Prisma.Decimal("0.0001"),
      minNotional: new Prisma.Decimal("10"),
      makerFeeRate: new Prisma.Decimal("0.001"),
      takerFeeRate: new Prisma.Decimal("0.001"),
      baseAsset: { id: "asset-btc", symbol: "BTC", name: "Bitcoin", precision: 8 },
      quoteAsset: { id: "asset-vusd", symbol: "VUSD", name: "Virtual USD", precision: 2 },
    });

    mockOrderService.getUserOrders.mockResolvedValue([]);
    mockOrderService.placeLimitOrder.mockResolvedValue({});
    mockWalletService.getUserWallets.mockResolvedValue([
      {
        assetId: "asset-btc",
        scope: WalletScope.DEMO,
        available: new Prisma.Decimal("10"),
        total: new Prisma.Decimal("10"),
      },
      {
        assetId: "asset-vusd",
        scope: WalletScope.DEMO,
        available: new Prisma.Decimal("500000"),
        total: new Prisma.Decimal("500000"),
      },
    ]);
  });

  it("embeds a unique per-boot nonce into idempotency keys so restarts never collide on cycle 1", async () => {
    const fakeOracle: PriceOracle = {
      start: () => {},
      stop: async () => {},
      getTicker: () => ({
        externalSymbol: "BTCUSDT",
        bestBid: new Prisma.Decimal("64995"),
        bestBidQty: new Prisma.Decimal("1"),
        bestAsk: new Prisma.Decimal("65005"),
        bestAskQty: new Prisma.Decimal("1"),
        midPrice: new Prisma.Decimal("65000"),
        spread: new Prisma.Decimal("10"),
        spreadBps: new Prisma.Decimal("1.538"),
        exchangeUpdateId: 100,
        receivedAt: Date.now(),
        isStale: false,
        source: "BINANCE_ORACLE",
      }),
    };

    const config: MarketMakerConfig = {
      enabled: true,
      botEmail: "mm-bot@sikka.internal",
      refreshIntervalMs: 3000,
      markets: [
        {
          marketSymbol: "BTC_VUSD",
          externalSymbol: "BTCUSDT",
          levels: [{ spreadPct: "0.001", size: "0.01" }],
          refreshTolerancePct: "0.0005",
          maxOrderAgeMs: 30000,
          targetBaseRatio: "0.50",
          skewUpperRatio: "0.70",
          skewLowerRatio: "0.30",
        },
      ],
    };

    const workerBootA = new MarketMakerWorker({
      config,
      oracle: fakeOracle,
      resolveBotUserId: async () => "bot-user-1",
    });
    await workerBootA.runCycle("BTC_VUSD");

    const keysBootA = mockOrderService.placeLimitOrder.mock.calls.map(
      (call) => call[0].idempotencyKey as string,
    );
    expect(keysBootA.length).toBe(2);
    expect(keysBootA[0]).toMatch(/^mm:BTC_VUSD:[a-f0-9]{8}:1:(BUY|SELL):0$/);

    mockOrderService.placeLimitOrder.mockClear();

    const workerBootB = new MarketMakerWorker({
      config,
      oracle: fakeOracle,
      resolveBotUserId: async () => "bot-user-1",
    });
    await workerBootB.runCycle("BTC_VUSD");

    const keysBootB = mockOrderService.placeLimitOrder.mock.calls.map(
      (call) => call[0].idempotencyKey as string,
    );
    expect(keysBootB.length).toBe(2);
    expect(keysBootB[0]).not.toBe(keysBootA[0]);
    expect(keysBootB[1]).not.toBe(keysBootA[1]);
    expect(keysBootB.some((k) => k.includes(`:${OrderSide.BUY}:`))).toBe(true);
    expect(keysBootB.some((k) => k.includes(`:${OrderSide.SELL}:`))).toBe(true);
  });
});

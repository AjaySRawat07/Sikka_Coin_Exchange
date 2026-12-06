import { describe, it, expect, vi, beforeEach } from "vitest";
import { AssetType, MarketStatus, OrderSide, OrderStatus, OrderType, Prisma } from "@prisma/client";

const mockRepo = vi.hoisted(() => ({
  findMarketBySymbol: vi.fn(),
  findByUserAndIdempotencyKey: vi.fn(),
  findWalletByUserAndAsset: vi.fn(),
  findAllByUserId: vi.fn(),
  findByIdAndUserId: vi.fn(),
  findOrderOwnership: vi.fn(),
  placeLimitOrder: vi.fn(),
  cancelOrder: vi.fn(),
}));

const mockTradeRepo = vi.hoisted(() => ({
  settleMatchedOrder: vi.fn(),
}));

const mockTradeService = vi.hoisted(() => ({
  rehydrateMarketBook: vi.fn(),
}));

vi.mock("../order.repository.js", () => ({
  orderRepository: mockRepo,
}));

vi.mock("../../trade/trade.repository.js", () => ({
  tradeRepository: mockTradeRepo,
}));

vi.mock("../../trade/trade.service.js", () => ({
  tradeService: mockTradeService,
}));

import { orderService, computeRequiredLock } from "../order.service.js";
import { bookRegistry } from "../../matching/book-registry.js";
import { eventBus } from "../../realtime/event-bus.js";
import { BadRequestError, ConflictError, NotFoundError } from "../../../utils/errors.js";

const btcAsset = { id: "asset-btc", symbol: "BTC", name: "Bitcoin", precision: 8 };
const usdtAsset = { id: "asset-usdt", symbol: "USDT", name: "Tether USD", precision: 6 };

const btcMarket = {
  id: "mkt-btc-usdt",
  symbol: "BTC_USDT",
  baseAssetId: "asset-btc",
  quoteAssetId: "asset-usdt",
  status: MarketStatus.TRADING,
  tickSize: new Prisma.Decimal("0.01"),
  stepSize: new Prisma.Decimal("0.00001"),
  minQty: new Prisma.Decimal("0.0001"),
  minNotional: new Prisma.Decimal("10"),
  makerFeeRate: new Prisma.Decimal("0.001"),
  takerFeeRate: new Prisma.Decimal("0.001"),
  baseAsset: btcAsset,
  quoteAsset: usdtAsset,
};

describe("OrderService", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    bookRegistry.clearAll();
    eventBus.removeAllListeners();
  });

  it("computes asymmetric reservation: BUY locks quote * (1 + takerFeeRate), SELL locks base quantity only", () => {
    const buyLock = computeRequiredLock(
      btcMarket,
      OrderSide.BUY,
      new Prisma.Decimal("100000"),
      new Prisma.Decimal("1"),
    );
    expect(buyLock.lockedAssetId).toBe("asset-usdt");
    expect(buyLock.requiredLock.toFixed()).toBe("100100");

    const sellLock = computeRequiredLock(
      btcMarket,
      OrderSide.SELL,
      new Prisma.Decimal("100000"),
      new Prisma.Decimal("1"),
    );
    expect(sellLock.lockedAssetId).toBe("asset-btc");
    expect(sellLock.requiredLock.toFixed()).toBe("1");
  });

  it("places a Limit BUY order locking quote currency + taker fee", async () => {
    mockRepo.findMarketBySymbol.mockResolvedValue(btcMarket);
    mockRepo.findByUserAndIdempotencyKey.mockResolvedValue(null);
    mockRepo.placeLimitOrder.mockResolvedValue({
      alreadyExisted: false,
      order: {
        id: "ord-buy-1",
        userId: "user-1",
        marketId: "mkt-btc-usdt",
        side: OrderSide.BUY,
        type: OrderType.LIMIT,
        status: OrderStatus.OPEN,
        price: new Prisma.Decimal("50000"),
        quantity: new Prisma.Decimal("0.01"),
        filledQuantity: new Prisma.Decimal("0"),
        lockedAssetId: "asset-usdt",
        lockedAmount: new Prisma.Decimal("500.5"),
        remainingLockedAmount: new Prisma.Decimal("500.5"),
        idempotencyKey: "k-buy-1",
        sequence: 1n,
        cancelledAt: null,
        createdAt: new Date(),
        updatedAt: new Date(),
        market: { symbol: "BTC_USDT" },
        lockedAsset: usdtAsset,
      },
      wallet: {
        id: "w-usdt",
        userId: "user-1",
        assetId: "asset-usdt",
        available: new Prisma.Decimal("499.5"),
        locked: new Prisma.Decimal("500.5"),
        createdAt: new Date(),
        updatedAt: new Date(),
        asset: { ...usdtAsset, type: AssetType.CRYPTO, isActive: true },
      },
    });

    const res = await orderService.placeLimitOrder({
      userId: "user-1",
      marketSymbol: "btc_usdt",
      side: OrderSide.BUY,
      price: "50000.00",
      quantity: "0.01",
      idempotencyKey: "k-buy-1",
    });

    expect(mockRepo.placeLimitOrder).toHaveBeenCalledWith(
      expect.objectContaining({
        lockedAssetId: "asset-usdt",
        requiredLock: new Prisma.Decimal("500.5"),
      }),
    );
    expect(res.idempotentReplay).toBe(false);
    expect(res.wallet.total.toFixed()).toBe("1000");
  });

  it("surfaces structured market validator error codes (FILTER_FAILURE_PRICE, MARKET_NOT_TRADING)", async () => {
    mockRepo.findMarketBySymbol.mockResolvedValueOnce(btcMarket);
    mockRepo.findByUserAndIdempotencyKey.mockResolvedValue(null);

    await expect(
      orderService.placeLimitOrder({
        userId: "u-1",
        marketSymbol: "BTC_USDT",
        side: OrderSide.BUY,
        price: "50000.005",
        quantity: "0.01",
        idempotencyKey: "k-tick",
      }),
    ).rejects.toMatchObject({
      statusCode: 400,
      code: "FILTER_FAILURE_PRICE",
    });

    mockRepo.findMarketBySymbol.mockResolvedValueOnce({
      ...btcMarket,
      status: MarketStatus.CANCEL_ONLY,
    });
    await expect(
      orderService.placeLimitOrder({
        userId: "u-1",
        marketSymbol: "BTC_USDT",
        side: OrderSide.BUY,
        price: "50000",
        quantity: "0.01",
        idempotencyKey: "k-halt",
      }),
    ).rejects.toMatchObject({
      statusCode: 400,
      code: "MARKET_NOT_TRADING",
    });

    expect(mockRepo.placeLimitOrder).not.toHaveBeenCalled();
  });

  it("replays matching idempotency key and rejects mismatched payload with ConflictError", async () => {
    const existing = {
      id: "ord-1",
      userId: "u-1",
      marketId: "mkt-btc-usdt",
      side: OrderSide.SELL,
      type: OrderType.LIMIT,
      status: OrderStatus.OPEN,
      price: new Prisma.Decimal("50000"),
      quantity: new Prisma.Decimal("0.5"),
      filledQuantity: new Prisma.Decimal("0"),
      lockedAssetId: "asset-btc",
      lockedAmount: new Prisma.Decimal("0.5"),
      remainingLockedAmount: new Prisma.Decimal("0.5"),
      idempotencyKey: "k-sell-1",
      sequence: 2n,
      cancelledAt: null,
      createdAt: new Date(),
      updatedAt: new Date(),
      market: { symbol: "BTC_USDT" },
      lockedAsset: btcAsset,
    };

    mockRepo.findMarketBySymbol.mockResolvedValue(btcMarket);
    mockRepo.findByUserAndIdempotencyKey.mockResolvedValue(existing);
    mockRepo.findWalletByUserAndAsset.mockResolvedValue({
      id: "w-btc",
      userId: "u-1",
      assetId: "asset-btc",
      available: new Prisma.Decimal("1.5"),
      locked: new Prisma.Decimal("0.5"),
      createdAt: new Date(),
      updatedAt: new Date(),
      asset: { ...btcAsset, type: AssetType.CRYPTO, isActive: true },
    });

    const replay = await orderService.placeLimitOrder({
      userId: "u-1",
      marketSymbol: "BTC_USDT",
      side: OrderSide.SELL,
      price: "50000.00",
      quantity: "0.50",
      idempotencyKey: "k-sell-1",
    });
    expect(replay.idempotentReplay).toBe(true);

    await expect(
      orderService.placeLimitOrder({
        userId: "u-1",
        marketSymbol: "BTC_USDT",
        side: OrderSide.BUY,
        price: "50000.00",
        quantity: "0.50",
        idempotencyKey: "k-sell-1",
      }),
    ).rejects.toThrow(ConflictError);

    mockRepo.findByIdAndUserId.mockResolvedValue(null);
    await expect(orderService.getUserOrderById("u-1", "missing")).rejects.toThrow(NotFoundError);
  });

  it("emits post-commit orderbook:changed and trade:executed only on real state changes", async () => {
    const bookEvents: Array<{ marketSymbol: string; lastSequence: string; bids: [string, string][] }> =
      [];
    const tradeEvents: Array<{ id: string; price: string; sequence: string }> = [];

    eventBus.subscribe("orderbook:changed", (evt) => {
      bookEvents.push({
        marketSymbol: evt.marketSymbol,
        lastSequence: evt.snapshot.lastSequence,
        bids: evt.snapshot.bids,
      });
    });
    eventBus.subscribe("trade:executed", (evt) => {
      tradeEvents.push({
        id: evt.trade.id,
        price: evt.trade.price,
        sequence: evt.trade.sequence,
      });
    });

    const restingAsk = {
      id: "ord-ask-1",
      userId: "maker-1",
      marketId: "mkt-btc-usdt",
      side: OrderSide.SELL,
      type: OrderType.LIMIT,
      status: OrderStatus.OPEN,
      price: new Prisma.Decimal("50000"),
      quantity: new Prisma.Decimal("0.01"),
      filledQuantity: new Prisma.Decimal("0"),
      lockedAssetId: "asset-btc",
      lockedAmount: new Prisma.Decimal("0.01"),
      remainingLockedAmount: new Prisma.Decimal("0.01"),
      idempotencyKey: "k-ask-1",
      sequence: 10n,
      cancelledAt: null,
      createdAt: new Date("2026-12-07T00:00:00Z"),
      updatedAt: new Date("2026-12-07T00:00:00Z"),
      market: { symbol: "BTC_USDT" },
      lockedAsset: btcAsset,
    };

    const btcWallet = {
      id: "w-btc",
      userId: "maker-1",
      assetId: "asset-btc",
      available: new Prisma.Decimal("0.99"),
      locked: new Prisma.Decimal("0.01"),
      createdAt: new Date(),
      updatedAt: new Date(),
      asset: { ...btcAsset, type: AssetType.CRYPTO, isActive: true },
    };

    mockRepo.findMarketBySymbol.mockResolvedValue(btcMarket);
    mockRepo.findByUserAndIdempotencyKey.mockResolvedValue(null);
    mockRepo.placeLimitOrder.mockResolvedValueOnce({
      alreadyExisted: false,
      order: restingAsk,
      wallet: btcWallet,
    });

    await orderService.placeLimitOrder({
      userId: "maker-1",
      marketSymbol: "BTC_USDT",
      side: OrderSide.SELL,
      price: "50000",
      quantity: "0.01",
      idempotencyKey: "k-ask-1",
    });

    // In-lock idempotent replay must not re-emit
    mockRepo.placeLimitOrder.mockResolvedValueOnce({
      alreadyExisted: true,
      order: restingAsk,
      wallet: btcWallet,
    });
    await orderService.placeLimitOrder({
      userId: "maker-1",
      marketSymbol: "BTC_USDT",
      side: OrderSide.SELL,
      price: "50000",
      quantity: "0.01",
      idempotencyKey: "k-ask-replay",
    });

    expect(bookEvents).toHaveLength(1);
    expect(tradeEvents).toHaveLength(0);

    // Crossing taker BUY fails during settlement DB commit -> emits ZERO trades/book events
    const takerBuy = {
      ...restingAsk,
      id: "ord-buy-2",
      userId: "taker-1",
      side: OrderSide.BUY,
      lockedAssetId: "asset-usdt",
      lockedAsset: usdtAsset,
      sequence: 11n,
      idempotencyKey: "k-buy-fail",
    };
    mockRepo.placeLimitOrder.mockResolvedValueOnce({
      alreadyExisted: false,
      order: takerBuy,
      wallet: { ...btcWallet, userId: "taker-1", assetId: "asset-usdt" },
    });
    mockTradeRepo.settleMatchedOrder.mockRejectedValueOnce(new Error("DB deadlock"));

    await expect(
      orderService.placeLimitOrder({
        userId: "taker-1",
        marketSymbol: "BTC_USDT",
        side: OrderSide.BUY,
        price: "50000",
        quantity: "0.01",
        idempotencyKey: "k-buy-fail",
      }),
    ).rejects.toThrow("DB deadlock");

    expect(mockTradeService.rehydrateMarketBook).toHaveBeenCalledWith("mkt-btc-usdt");
    expect(bookEvents).toHaveLength(1);
    expect(tradeEvents).toHaveLength(0);

    // Re-add resting ask onto book and settle cleanly -> emits trade:executed + orderbook:changed
    bookRegistry.getOrCreateBook("mkt-btc-usdt").addRestingOrder({
      id: restingAsk.id,
      userId: restingAsk.userId,
      marketId: restingAsk.marketId,
      side: "SELL",
      price: new (await import("decimal.js")).Decimal("50000"),
      quantity: new (await import("decimal.js")).Decimal("0.01"),
      remainingQty: new (await import("decimal.js")).Decimal("0.01"),
      sequence: 10n,
    });

    mockRepo.placeLimitOrder.mockResolvedValueOnce({
      alreadyExisted: false,
      order: { ...takerBuy, id: "ord-buy-3", sequence: 12n },
      wallet: { ...btcWallet, userId: "taker-1", assetId: "asset-usdt" },
    });
    mockTradeRepo.settleMatchedOrder.mockResolvedValueOnce({
      takerOrder: { ...takerBuy, id: "ord-buy-3", status: OrderStatus.FILLED, sequence: 12n },
      takerWallet: { ...btcWallet, userId: "taker-1", assetId: "asset-usdt" },
      trades: [
        {
          id: "tr-101",
          marketId: "mkt-btc-usdt",
          buyOrderId: "ord-buy-3",
          sellOrderId: "ord-ask-1",
          buyerId: "taker-1",
          sellerId: "maker-1",
          makerOrderId: "ord-ask-1",
          takerOrderId: "ord-buy-3",
          price: new Prisma.Decimal("50000"),
          quantity: new Prisma.Decimal("0.01"),
          quoteAmount: new Prisma.Decimal("500"),
          buyerFee: new Prisma.Decimal("0.5"),
          sellerFee: new Prisma.Decimal("0.5"),
          sequence: 99n,
          createdAt: new Date("2026-12-07T00:05:00.000Z"),
          market: { symbol: "BTC_USDT" },
        },
      ],
    });

    await orderService.placeLimitOrder({
      userId: "taker-1",
      marketSymbol: "BTC_USDT",
      side: OrderSide.BUY,
      price: "50000",
      quantity: "0.01",
      idempotencyKey: "k-buy-ok",
    });

    expect(tradeEvents).toEqual([{ id: "tr-101", price: "50000", sequence: "99" }]);
    expect(bookEvents).toHaveLength(2);

    // Cancel succeeds -> emits updated book
    mockRepo.findOrderOwnership.mockResolvedValueOnce({ id: "ord-rest-1", marketId: "mkt-btc-usdt" });
    mockRepo.cancelOrder.mockResolvedValueOnce({
      order: { ...restingAsk, id: "ord-rest-1", status: OrderStatus.CANCELLED },
      wallet: btcWallet,
    });
    await orderService.cancelOrder("maker-1", "ord-rest-1");
    expect(bookEvents).toHaveLength(3);
  });
});

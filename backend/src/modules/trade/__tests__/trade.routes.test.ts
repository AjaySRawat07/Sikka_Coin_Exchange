import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import request from "supertest";
import { Prisma } from "@prisma/client";

const mockPrisma = vi.hoisted(() => ({
  session: {
    findUnique: vi.fn(),
  },
}));

const mockTradeService = vi.hoisted(() => ({
  getOrderBook: vi.fn(),
  getRecentMarketTrades: vi.fn(),
  getUserTrades: vi.fn(),
}));

vi.mock("../../../config/prisma.js", () => ({
  default: mockPrisma,
  prisma: mockPrisma,
}));

vi.mock("../trade.service.js", () => ({
  tradeService: mockTradeService,
}));

import app from "../../../app.js";
import { generateAccessToken } from "../../../common/utils/token.js";
import { NotFoundError } from "../../../utils/errors.js";

function makeTrade(overrides?: Record<string, unknown>) {
  return {
    id: "tr-1",
    marketId: "mkt-btc-usdt",
    buyOrderId: "ord-buy-1",
    sellOrderId: "ord-sell-1",
    buyerId: "alice-id",
    sellerId: "bob-id",
    makerOrderId: "ord-sell-1",
    takerOrderId: "ord-buy-1",
    price: new Prisma.Decimal("60000"),
    quantity: new Prisma.Decimal("0.1"),
    quoteAmount: new Prisma.Decimal("6000"),
    buyerFee: new Prisma.Decimal("6"),
    sellerFee: new Prisma.Decimal("6"),
    sequence: 42n,
    createdAt: new Date("2026-01-01T00:00:00Z"),
    market: { symbol: "BTC_USDT" },
    ...overrides,
  };
}

describe("Trade & Orderbook Routes", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubEnv("JWT_ACCESS_SECRET", "test-secret-key-at-least-32-chars-long!!");
    vi.stubEnv("JWT_ISSUER", "sikka-exchange");
    vi.stubEnv("JWT_AUDIENCE", "sikka-api");
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  function mockValidSession(userId: string, status: "ACTIVE" | "SUSPENDED" = "ACTIVE") {
    mockPrisma.session.findUnique.mockResolvedValue({
      id: "sess-1",
      userId,
      revokedAt: null,
      expiresAt: new Date(Date.now() + 60_000),
      user: { id: userId, status },
    });
  }

  it("GET /api/markets/:symbol/orderbook returns public bids/asks and validates depth/symbol", async () => {
    mockTradeService.getOrderBook.mockResolvedValueOnce({
      symbol: "BTC_USDT",
      snapshot: {
        marketId: "mkt-btc-usdt",
        bids: [["59900", "0.5"]],
        asks: [["60000", "0.25"]],
        lastSequence: "10",
      },
    });

    const okRes = await request(app).get("/api/markets/btc_usdt/orderbook?depth=10");
    expect(okRes.status).toBe(200);
    expect(mockTradeService.getOrderBook).toHaveBeenCalledWith("BTC_USDT", 10);
    expect(okRes.body.data).toEqual({
      symbol: "BTC_USDT",
      bids: [["59900", "0.5"]],
      asks: [["60000", "0.25"]],
      lastSequence: "10",
    });

    const badDepth = await request(app).get("/api/markets/BTC_USDT/orderbook?depth=500");
    expect(badDepth.status).toBe(400);

    mockTradeService.getOrderBook.mockRejectedValueOnce(new NotFoundError("Market not found"));
    const missing = await request(app).get("/api/markets/DOGE_USDT/orderbook");
    expect(missing.status).toBe(404);
  });

  it("GET /api/markets/:symbol/trades exposes public tape without user IDs or private fees", async () => {
    mockTradeService.getRecentMarketTrades.mockResolvedValueOnce([makeTrade()]);

    const res = await request(app).get("/api/markets/btc_usdt/trades?limit=25");
    expect(res.status).toBe(200);
    expect(mockTradeService.getRecentMarketTrades).toHaveBeenCalledWith("BTC_USDT", 25);
    expect(res.body.data.trades[0]).toMatchObject({
      id: "tr-1",
      marketSymbol: "BTC_USDT",
      price: "60000",
      quantity: "0.1",
      quoteAmount: "6000",
      takerSide: "BUY",
      sequence: "42",
    });
    expect(res.body.data.trades[0].buyerId).toBeUndefined();
    expect(res.body.data.trades[0].buyerFee).toBeUndefined();
  });

  it("GET /api/trades requires auth (401), allows SUSPENDED reads, and hides counterparty fields", async () => {
    const unauth = await request(app).get("/api/trades");
    expect(unauth.status).toBe(401);

    const token = await generateAccessToken({ userId: "alice-id", sessionId: "sess-1" });
    mockValidSession("alice-id", "SUSPENDED");
    mockTradeService.getUserTrades.mockResolvedValueOnce([makeTrade()]);

    const res = await request(app)
      .get("/api/trades")
      .set("Authorization", `Bearer ${token}`);

    expect(res.status).toBe(200);
    expect(mockTradeService.getUserTrades).toHaveBeenCalledWith("alice-id", 50);
    expect(res.body.data.trades[0]).toMatchObject({
      id: "tr-1",
      orderId: "ord-buy-1",
      side: "BUY",
      role: "TAKER",
      fee: "6",
    });
    expect(res.body.data.trades[0].sellerId).toBeUndefined();
  });
});

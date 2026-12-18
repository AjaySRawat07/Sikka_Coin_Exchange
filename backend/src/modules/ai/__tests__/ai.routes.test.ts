import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import request from "supertest";
import { MarketStatus, Prisma, WalletScope } from "@prisma/client";

const mockPrisma = vi.hoisted(() => ({
  session: { findUnique: vi.fn() },
  trade: { findMany: vi.fn() },
}));

const mockMarketRepo = vi.hoisted(() => ({
  findBySymbol: vi.fn(),
}));

const mockOrderRepo = vi.hoisted(() => ({
  findMarketBySymbol: vi.fn(),
  findWalletByUserAndAsset: vi.fn(),
  placeLimitOrder: vi.fn(),
  cancelOrder: vi.fn(),
}));

const mockOracle = vi.hoisted(() => ({
  getTicker: vi.fn(),
  getHealth: vi.fn(),
}));

vi.mock("../../../config/prisma.js", () => ({
  default: mockPrisma,
  prisma: mockPrisma,
}));

vi.mock("../../market/market.repository.js", () => ({
  marketRepository: mockMarketRepo,
}));

vi.mock("../../order/order.repository.js", () => ({
  orderRepository: mockOrderRepo,
}));

vi.mock("../../market-data/binance-oracle.client.js", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../market-data/binance-oracle.client.js")>();
  return {
    ...actual,
    binanceOracle: mockOracle,
  };
});

import app from "../../../app.js";
import { generateAccessToken } from "../../../common/utils/token.js";

describe("AI & Behavior Read-Only HTTP Routes", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubEnv("JWT_ACCESS_SECRET", "test-secret-key-at-least-32-chars-long!!");
    vi.stubEnv("JWT_ISSUER", "sikka-exchange");
    vi.stubEnv("JWT_AUDIENCE", "sikka-api");
    vi.stubEnv("ENABLE_AI_FEATURES", "false");
    vi.stubEnv("GEMINI_API_KEY", "super-secret-gemini-key-never-leak");

    const demoMarket = {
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
      externalSymbol: "BTCUSDT",
      baseAsset: { id: "asset-btc", symbol: "BTC", name: "Bitcoin", precision: 8 },
      quoteAsset: { id: "asset-vusd", symbol: "VUSD", name: "Virtual USD", precision: 2 },
    };

    mockMarketRepo.findBySymbol.mockResolvedValue(demoMarket);
    mockOrderRepo.findMarketBySymbol.mockResolvedValue(demoMarket);
    mockOrderRepo.findWalletByUserAndAsset.mockResolvedValue({
      id: "w-demo-1",
      userId: "user-1",
      assetId: "asset-vusd",
      scope: WalletScope.DEMO,
      available: new Prisma.Decimal("100000.00"),
      locked: new Prisma.Decimal("0.00"),
    });
    mockOracle.getTicker.mockReturnValue({
      externalSymbol: "BTCUSDT",
      bestBid: new Prisma.Decimal("64995"),
      bestAsk: new Prisma.Decimal("65005"),
      bestBidQty: new Prisma.Decimal("1.5"),
      bestAskQty: new Prisma.Decimal("1.0"),
      midPrice: new Prisma.Decimal("65000"),
      spread: new Prisma.Decimal("10"),
      spreadBps: new Prisma.Decimal("1.54"),
      priceChangePercent24h: new Prisma.Decimal("2.30"),
      exchangeUpdateId: 42,
      receivedAt: Date.now(),
      isStale: false,
      source: "BINANCE_ORACLE",
    });
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  function mockActiveSession(userId: string) {
    mockPrisma.session.findUnique.mockResolvedValue({
      id: "sess-1",
      userId,
      revokedAt: null,
      expiresAt: new Date(Date.now() + 60_000),
      user: { id: userId, status: "ACTIVE" },
    });
  }

  it("GET /api/ai/markets/:symbol/brief works unauthenticated and returns deterministic fallback when AI is disabled", async () => {
    const res = await request(app).get("/api/ai/markets/btc_vusd/brief");
    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.data.symbol).toBe("BTC_VUSD");
    expect(res.body.data.externalSymbol).toBe("BTCUSDT");
    expect(res.body.data.aiMeta.source).toBe("fallback");
    expect(res.body.data.summary).toContain("+2.30%");
  });

  it("POST /api/ai/order-check enforces auth (401), Zod validation (400), scope isolation, and never mutates orders", async () => {
    const unauth = await request(app).post("/api/ai/order-check").send({});
    expect(unauth.status).toBe(401);

    const token = await generateAccessToken({ userId: "user-1", sessionId: "sess-1" });
    mockActiveSession("user-1");

    const badBody = await request(app)
      .post("/api/ai/order-check")
      .set("Authorization", `Bearer ${token}`)
      .send({ marketSymbol: "BTC_VUSD", side: "BUY", price: "-10", quantity: "0" });
    expect(badBody.status).toBe(400);

    const ok = await request(app)
      .post("/api/ai/order-check")
      .set("Authorization", `Bearer ${token}`)
      .send({
        marketSymbol: "BTC_VUSD",
        side: "BUY",
        price: "65000.00",
        quantity: "0.1000",
      });

    expect(ok.status).toBe(200);
    expect(ok.body.data.metrics.scope).toBe("DEMO");
    expect(ok.body.data.metrics.valid).toBe(true);
    expect(ok.body.data.metrics.requiredLock).toBe("6506.5");
    expect(mockOrderRepo.findWalletByUserAndAsset).toHaveBeenCalledWith(
      "user-1",
      "asset-vusd",
      WalletScope.DEMO,
    );
    expect(mockOrderRepo.placeLimitOrder).not.toHaveBeenCalled();
    expect(mockOrderRepo.cancelOrder).not.toHaveBeenCalled();
  });

  it("POST /api/ai/behavior-coach requires auth, isolates scope, and enforces 5/hour rate limit (429)", async () => {
    const unauth = await request(app)
      .post("/api/ai/behavior-coach")
      .send({ scope: "DEMO" });
    expect(unauth.status).toBe(401);

    const token = await generateAccessToken({ userId: "rate-user", sessionId: "sess-1" });
    mockActiveSession("rate-user");
    mockPrisma.trade.findMany.mockResolvedValue([]);

    for (let i = 0; i < 5; i += 1) {
      const r = await request(app)
        .post("/api/ai/behavior-coach")
        .set("Authorization", `Bearer ${token}`)
        .send({ scope: "DEMO" });
      expect(r.status).toBe(200);
      expect(r.body.data.aiMeta.source).toBe("fallback");
    }

    expect(mockPrisma.trade.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          market: { scope: WalletScope.DEMO },
        }),
      }),
    );

    const throttled = await request(app)
      .post("/api/ai/behavior-coach")
      .set("Authorization", `Bearer ${token}`)
      .send({ scope: "DEMO" });
    expect(throttled.status).toBe(429);
  });

  it("GET /health/ai returns observability counters without leaking GEMINI_API_KEY", async () => {
    const res = await request(app).get("/health/ai");
    expect(res.status).toBe(200);
    const rawJson = JSON.stringify(res.body);
    expect(rawJson).not.toContain("super-secret-gemini-key-never-leak");
    expect(res.body.data).toMatchObject({
      enabled: false,
      today: expect.objectContaining({
        tokensUsedGlobal: expect.any(Number),
        globalLimit: expect.any(Number),
      }),
    });
  });
});

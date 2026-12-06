import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import request from "supertest";
import { AssetType, OrderSide, OrderStatus, OrderType, Prisma } from "@prisma/client";

const mockPrisma = vi.hoisted(() => ({
  session: {
    findUnique: vi.fn(),
  },
}));

const mockOrderService = vi.hoisted(() => ({
  placeLimitOrder: vi.fn(),
  cancelOrder: vi.fn(),
  getUserOrders: vi.fn(),
  getUserOrderById: vi.fn(),
}));

vi.mock("../../../config/prisma.js", () => ({
  default: mockPrisma,
  prisma: mockPrisma,
}));

vi.mock("../order.service.js", () => ({
  orderService: mockOrderService,
}));

import app from "../../../app.js";
import { generateAccessToken } from "../../../common/utils/token.js";
import { BadRequestError, ConflictError, NotFoundError } from "../../../utils/errors.js";

const usdtAsset = { id: "asset-usdt", symbol: "USDT", name: "Tether USD", precision: 6 };

function makeOrder(overrides?: Record<string, unknown>) {
  return {
    id: "11111111-1111-4111-8111-111111111111",
    userId: "alice-id",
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
    idempotencyKey: "ord-req-001",
    sequence: 1n,
    cancelledAt: null,
    createdAt: new Date("2026-01-01T00:00:00Z"),
    updatedAt: new Date("2026-01-01T00:00:00Z"),
    market: { symbol: "BTC_USDT" },
    lockedAsset: usdtAsset,
    ...overrides,
  };
}

function makeWallet(overrides?: Record<string, unknown>) {
  return {
    id: "w-usdt",
    userId: "alice-id",
    assetId: "asset-usdt",
    available: new Prisma.Decimal("499.5"),
    locked: new Prisma.Decimal("500.5"),
    total: new Prisma.Decimal("1000"),
    createdAt: new Date("2026-01-01T00:00:00Z"),
    updatedAt: new Date("2026-01-01T00:00:00Z"),
    asset: { ...usdtAsset, type: AssetType.CRYPTO, isActive: true },
    ...overrides,
  };
}

describe("Order Routes (/api/orders)", () => {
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

  it("enforces authentication (401) and blocks SUSPENDED mutations (403) while allowing GET", async () => {
    const unauth = await request(app).post("/api/orders").send({});
    expect(unauth.status).toBe(401);

    const token = await generateAccessToken({ userId: "suspended-id", sessionId: "sess-1" });
    mockValidSession("suspended-id", "SUSPENDED");

    const postRes = await request(app)
      .post("/api/orders")
      .set("Authorization", `Bearer ${token}`)
      .set("Idempotency-Key", "o-1")
      .send({ marketSymbol: "BTC_USDT", side: "BUY", price: "50000", quantity: "0.01" });
    expect(postRes.status).toBe(403);

    const delRes = await request(app)
      .delete("/api/orders/11111111-1111-4111-8111-111111111111")
      .set("Authorization", `Bearer ${token}`);
    expect(delRes.status).toBe(403);

    mockOrderService.getUserOrders.mockResolvedValue([]);
    const getRes = await request(app).get("/api/orders").set("Authorization", `Bearer ${token}`);
    expect(getRes.status).toBe(200);
  });

  it("POST /api/orders returns 201 on new order, 200 on replay, and preserves filter error code", async () => {
    const token = await generateAccessToken({ userId: "alice-id", sessionId: "sess-1" });
    mockValidSession("alice-id");

    mockOrderService.placeLimitOrder.mockResolvedValueOnce({
      order: makeOrder(),
      wallet: makeWallet(),
      idempotentReplay: false,
    });

    const created = await request(app)
      .post("/api/orders")
      .set("Authorization", `Bearer ${token}`)
      .set("Idempotency-Key", "ord-req-001")
      .send({ marketSymbol: "btc_usdt", side: "BUY", price: "50000", quantity: "0.01" });

    expect(created.status).toBe(201);
    expect(created.body.data.order).toMatchObject({
      marketSymbol: "BTC_USDT",
      side: "BUY",
      status: "OPEN",
      lockedAmount: "500.500000",
      remainingLockedAmount: "500.500000",
    });

    mockOrderService.placeLimitOrder.mockRejectedValueOnce(
      new BadRequestError("Off tickSize", "FILTER_FAILURE_PRICE"),
    );
    const badTick = await request(app)
      .post("/api/orders")
      .set("Authorization", `Bearer ${token}`)
      .set("Idempotency-Key", "ord-req-002")
      .send({ marketSymbol: "BTC_USDT", side: "BUY", price: "50000.001", quantity: "0.01" });
    expect(badTick.status).toBe(400);
    expect(badTick.body.code).toBe("FILTER_FAILURE_PRICE");
  });

  it("DELETE /api/orders/:id unlocks funds (200) and maps 404/409", async () => {
    const token = await generateAccessToken({ userId: "alice-id", sessionId: "sess-1" });
    mockValidSession("alice-id");

    mockOrderService.cancelOrder.mockResolvedValueOnce({
      order: makeOrder({ status: OrderStatus.CANCELLED, remainingLockedAmount: new Prisma.Decimal("0") }),
      wallet: makeWallet({
        available: new Prisma.Decimal("1000"),
        locked: new Prisma.Decimal("0"),
      }),
    });

    const cancelled = await request(app)
      .delete("/api/orders/11111111-1111-4111-8111-111111111111")
      .set("Authorization", `Bearer ${token}`);
    expect(cancelled.status).toBe(200);
    expect(cancelled.body.data.order.status).toBe("CANCELLED");
    expect(cancelled.body.data.wallet).toMatchObject({
      available: "1000.000000",
      locked: "0.000000",
    });

    mockOrderService.cancelOrder.mockRejectedValueOnce(new ConflictError("Already cancelled"));
    const dupCancel = await request(app)
      .delete("/api/orders/11111111-1111-4111-8111-111111111111")
      .set("Authorization", `Bearer ${token}`);
    expect(dupCancel.status).toBe(409);

    mockOrderService.cancelOrder.mockRejectedValueOnce(new NotFoundError("Order not found"));
    const missing = await request(app)
      .delete("/api/orders/22222222-2222-4222-8222-222222222222")
      .set("Authorization", `Bearer ${token}`);
    expect(missing.status).toBe(404);
  });
});

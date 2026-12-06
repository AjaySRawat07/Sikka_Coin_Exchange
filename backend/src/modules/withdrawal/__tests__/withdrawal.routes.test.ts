import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import request from "supertest";
import { AssetType, Prisma, WithdrawalStatus } from "@prisma/client";

const mockPrisma = vi.hoisted(() => ({
  session: {
    findUnique: vi.fn(),
  },
}));

const mockWithdrawalService = vi.hoisted(() => ({
  requestWithdrawal: vi.fn(),
  getUserWithdrawals: vi.fn(),
  getUserWithdrawalById: vi.fn(),
}));

vi.mock("../../../config/prisma.js", () => ({
  default: mockPrisma,
  prisma: mockPrisma,
}));

vi.mock("../withdrawal.service.js", () => ({
  withdrawalService: mockWithdrawalService,
}));

import app from "../../../app.js";
import { generateAccessToken } from "../../../common/utils/token.js";
import { BadRequestError, ConflictError, NotFoundError } from "../../../utils/errors.js";

const inrAsset = {
  id: "asset-inr",
  symbol: "INR",
  name: "Indian Rupee",
  type: AssetType.FIAT,
  precision: 2,
};

function makeWithdrawalRecord(overrides?: Record<string, unknown>) {
  return {
    id: "11111111-1111-4111-8111-111111111111",
    userId: "alice-id",
    walletId: "w-inr",
    amount: new Prisma.Decimal("2000"),
    destinationAddress: "upi@alicebank",
    status: WithdrawalStatus.PENDING,
    idempotencyKey: "wd-req-001",
    failureReason: null,
    completedAt: null,
    failedAt: null,
    createdAt: new Date("2026-01-01T00:00:00Z"),
    updatedAt: new Date("2026-01-01T00:00:00Z"),
    wallet: { asset: inrAsset },
    ...overrides,
  };
}

function makeWallet(overrides?: Record<string, unknown>) {
  return {
    id: "w-inr",
    userId: "alice-id",
    assetId: "asset-inr",
    available: new Prisma.Decimal("8000"),
    locked: new Prisma.Decimal("2000"),
    total: new Prisma.Decimal("10000"),
    createdAt: new Date("2026-01-01T00:00:00Z"),
    updatedAt: new Date("2026-01-01T00:00:00Z"),
    asset: { ...inrAsset, isActive: true },
    ...overrides,
  };
}

describe("Withdrawal Routes (/api/withdrawals)", () => {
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

  describe("Authentication, Trading Access & Internal Route Isolation", () => {
    it("returns 401 across withdrawal endpoints without an access token", async () => {
      const postRes = await request(app)
        .post("/api/withdrawals")
        .send({ assetSymbol: "INR", amount: "2000", destinationAddress: "upi@alice" });
      const listRes = await request(app).get("/api/withdrawals");
      const getRes = await request(app).get(
        "/api/withdrawals/11111111-1111-4111-8111-111111111111",
      );

      expect(postRes.status).toBe(401);
      expect(listRes.status).toBe(401);
      expect(getRes.status).toBe(401);
      expect(mockWithdrawalService.requestWithdrawal).not.toHaveBeenCalled();
    });

    it("blocks SUSPENDED users from POST /api/withdrawals (403) while allowing read-only GETs", async () => {
      const token = await generateAccessToken({ userId: "suspended-id", sessionId: "sess-1" });
      mockValidSession("suspended-id", "SUSPENDED");

      const postRes = await request(app)
        .post("/api/withdrawals")
        .set("Authorization", `Bearer ${token}`)
        .set("Idempotency-Key", "wd-1")
        .send({ assetSymbol: "INR", amount: "2000", destinationAddress: "upi@bank" });

      expect(postRes.status).toBe(403);
      expect(mockWithdrawalService.requestWithdrawal).not.toHaveBeenCalled();

      mockWithdrawalService.getUserWithdrawals.mockResolvedValue([]);
      const listRes = await request(app)
        .get("/api/withdrawals")
        .set("Authorization", `Bearer ${token}`);
      expect(listRes.status).toBe(200);
      expect(mockWithdrawalService.getUserWithdrawals).toHaveBeenCalledWith("suspended-id");
    });

    it("does not expose public complete or fail settlement endpoints", async () => {
      const token = await generateAccessToken({ userId: "alice-id", sessionId: "sess-1" });
      mockValidSession("alice-id");

      const completeRes = await request(app)
        .post("/api/withdrawals/11111111-1111-4111-8111-111111111111/complete")
        .set("Authorization", `Bearer ${token}`);
      const failRes = await request(app)
        .post("/api/withdrawals/11111111-1111-4111-8111-111111111111/fail")
        .set("Authorization", `Bearer ${token}`);

      expect(completeRes.status).toBe(404);
      expect(failRes.status).toBe(404);
    });
  });

  describe("POST /api/withdrawals", () => {
    it("returns 400 on missing Idempotency-Key, short destinationAddress, or invalid amount", async () => {
      const token = await generateAccessToken({ userId: "alice-id", sessionId: "sess-1" });
      mockValidSession("alice-id");

      const missingKey = await request(app)
        .post("/api/withdrawals")
        .set("Authorization", `Bearer ${token}`)
        .send({ assetSymbol: "INR", amount: "2000", destinationAddress: "upi@alice" });
      expect(missingKey.status).toBe(400);

      const badDest = await request(app)
        .post("/api/withdrawals")
        .set("Authorization", `Bearer ${token}`)
        .set("Idempotency-Key", "wd-bad-dest")
        .send({ assetSymbol: "INR", amount: "2000", destinationAddress: "x" });
      expect(badDest.status).toBe(400);

      const zeroAmount = await request(app)
        .post("/api/withdrawals")
        .set("Authorization", `Bearer ${token}`)
        .set("Idempotency-Key", "wd-zero")
        .send({ assetSymbol: "INR", amount: "0", destinationAddress: "upi@alice" });
      expect(zeroAmount.status).toBe(400);

      expect(mockWithdrawalService.requestWithdrawal).not.toHaveBeenCalled();
    });

    it("returns 201 on new withdrawal with locked wallet balance and ignores spoofed userId", async () => {
      const token = await generateAccessToken({ userId: "alice-id", sessionId: "sess-1" });
      mockValidSession("alice-id");
      mockWithdrawalService.requestWithdrawal.mockResolvedValue({
        withdrawal: makeWithdrawalRecord(),
        wallet: makeWallet(),
        idempotentReplay: false,
      });

      const res = await request(app)
        .post("/api/withdrawals")
        .set("Authorization", `Bearer ${token}`)
        .set("Idempotency-Key", "wd-req-001")
        .send({
          userId: "bob-id",
          assetSymbol: "inr",
          amount: "2000.00",
          destinationAddress: "upi@alicebank",
        });

      expect(res.status).toBe(201);
      expect(mockWithdrawalService.requestWithdrawal).toHaveBeenCalledWith({
        userId: "alice-id",
        assetSymbol: "INR",
        amount: "2000.00",
        destinationAddress: "upi@alicebank",
        idempotencyKey: "wd-req-001",
      });
      expect(res.body.data.withdrawal).toMatchObject({
        amount: "2000.00",
        status: "PENDING",
        destinationAddress: "upi@alicebank",
        asset: { symbol: "INR" },
      });
      expect(res.body.data.wallet).toMatchObject({
        available: "8000.00",
        locked: "2000.00",
        total: "10000.00",
      });
    });

    it("returns 200 on idempotent replay and maps 409/400/404 service errors", async () => {
      const token = await generateAccessToken({ userId: "alice-id", sessionId: "sess-1" });
      mockValidSession("alice-id");

      mockWithdrawalService.requestWithdrawal.mockResolvedValueOnce({
        withdrawal: makeWithdrawalRecord(),
        wallet: makeWallet(),
        idempotentReplay: true,
      });
      const replayRes = await request(app)
        .post("/api/withdrawals")
        .set("Authorization", `Bearer ${token}`)
        .set("Idempotency-Key", "wd-req-001")
        .send({ assetSymbol: "INR", amount: "2000.00", destinationAddress: "upi@alicebank" });
      expect(replayRes.status).toBe(200);

      mockWithdrawalService.requestWithdrawal.mockRejectedValueOnce(new ConflictError("Payload mismatch"));
      const conflictRes = await request(app)
        .post("/api/withdrawals")
        .set("Authorization", `Bearer ${token}`)
        .set("Idempotency-Key", "wd-req-001")
        .send({ assetSymbol: "INR", amount: "2000.00", destinationAddress: "upi@evil" });
      expect(conflictRes.status).toBe(409);

      mockWithdrawalService.requestWithdrawal.mockRejectedValueOnce(
        new BadRequestError("Insufficient INR available balance"),
      );
      const insufficientRes = await request(app)
        .post("/api/withdrawals")
        .set("Authorization", `Bearer ${token}`)
        .set("Idempotency-Key", "wd-req-002")
        .send({ assetSymbol: "INR", amount: "50000", destinationAddress: "upi@alicebank" });
      expect(insufficientRes.status).toBe(400);

      mockWithdrawalService.requestWithdrawal.mockRejectedValueOnce(new NotFoundError("Asset missing"));
      const notFoundRes = await request(app)
        .post("/api/withdrawals")
        .set("Authorization", `Bearer ${token}`)
        .set("Idempotency-Key", "wd-req-003")
        .send({ assetSymbol: "DOGE", amount: "100", destinationAddress: "doge-addr" });
      expect(notFoundRes.status).toBe(404);
    });
  });

  describe("GET /api/withdrawals/:id", () => {
    it("validates UUID param and enforces user-scoped lookup", async () => {
      const token = await generateAccessToken({ userId: "alice-id", sessionId: "sess-1" });
      mockValidSession("alice-id");

      const invalidId = await request(app)
        .get("/api/withdrawals/not-a-uuid")
        .set("Authorization", `Bearer ${token}`);
      expect(invalidId.status).toBe(400);

      mockWithdrawalService.getUserWithdrawalById.mockResolvedValueOnce(makeWithdrawalRecord());
      const okRes = await request(app)
        .get("/api/withdrawals/11111111-1111-4111-8111-111111111111")
        .set("Authorization", `Bearer ${token}`);
      expect(okRes.status).toBe(200);
      expect(mockWithdrawalService.getUserWithdrawalById).toHaveBeenCalledWith(
        "alice-id",
        "11111111-1111-4111-8111-111111111111",
      );

      mockWithdrawalService.getUserWithdrawalById.mockRejectedValueOnce(
        new NotFoundError("Withdrawal not found"),
      );
      const otherUserRes = await request(app)
        .get("/api/withdrawals/22222222-2222-4222-8222-222222222222")
        .set("Authorization", `Bearer ${token}`);
      expect(otherUserRes.status).toBe(404);
    });
  });
});

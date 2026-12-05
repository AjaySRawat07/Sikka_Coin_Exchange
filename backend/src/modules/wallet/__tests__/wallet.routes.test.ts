import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import request from "supertest";
import { AssetType, Prisma } from "@prisma/client";

const mockPrisma = vi.hoisted(() => ({
  session: {
    findUnique: vi.fn(),
  },
}));

const mockWalletService = vi.hoisted(() => ({
  getUserWallets: vi.fn(),
  getOrCreateWalletBySymbol: vi.fn(),
}));

vi.mock("../../../config/prisma.js", () => ({
  default: mockPrisma,
  prisma: mockPrisma,
}));

vi.mock("../wallet.service.js", () => ({
  walletService: mockWalletService,
}));

import app from "../../../app.js";
import { generateAccessToken } from "../../../common/utils/token.js";
import { NotFoundError } from "../../../utils/errors.js";

describe("Wallet Routes (/api/wallets)", () => {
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

  describe("Authentication enforcement", () => {
    it("returns 401 when requesting GET /api/wallets without access token", async () => {
      const res = await request(app).get("/api/wallets");
      expect(res.status).toBe(401);
      expect(mockWalletService.getUserWallets).not.toHaveBeenCalled();
    });

    it("returns 401 when requesting GET /api/wallets/INR without access token", async () => {
      const res = await request(app).get("/api/wallets/INR");
      expect(res.status).toBe(401);
      expect(mockWalletService.getOrCreateWalletBySymbol).not.toHaveBeenCalled();
    });
  });

  describe("GET /api/wallets", () => {
    it("queries strictly using authenticated req.auth.userId and preserves 18-decimal string precision", async () => {
      const token = await generateAccessToken({ userId: "alice-id", sessionId: "sess-1" });
      mockValidSession("alice-id");

      mockWalletService.getUserWallets.mockResolvedValue([
        {
          id: "w-eth",
          userId: "alice-id",
          assetId: "asset-eth",
          available: new Prisma.Decimal("1.123456789012345678"),
          locked: new Prisma.Decimal("0.000000000000000001"),
          total: new Prisma.Decimal("1.123456789012345679"),
          createdAt: new Date("2026-01-01T00:00:00Z"),
          updatedAt: new Date("2026-01-01T00:00:00Z"),
          asset: {
            id: "asset-eth",
            symbol: "ETH",
            name: "Ethereum",
            type: AssetType.CRYPTO,
            precision: 18,
            isActive: true,
          },
        },
      ]);

      // Even if caller passes ?userId=bob-id, only alice-id is queried
      const res = await request(app)
        .get("/api/wallets?userId=bob-id")
        .set("Authorization", `Bearer ${token}`);

      expect(res.status).toBe(200);
      expect(mockWalletService.getUserWallets).toHaveBeenCalledWith("alice-id");
      expect(res.body.data.wallets[0]).toMatchObject({
        id: "w-eth",
        userId: "alice-id",
        available: "1.123456789012345678",
        locked: "0.000000000000000001",
        total: "1.123456789012345679",
      });
      expect(typeof res.body.data.wallets[0].available).toBe("string");
    });

    it("allows SUSPENDED users to view their wallets (read-only)", async () => {
      const token = await generateAccessToken({ userId: "suspended-id", sessionId: "sess-1" });
      mockValidSession("suspended-id", "SUSPENDED");
      mockWalletService.getUserWallets.mockResolvedValue([]);

      const res = await request(app)
        .get("/api/wallets")
        .set("Authorization", `Bearer ${token}`);

      expect(res.status).toBe(200);
      expect(mockWalletService.getUserWallets).toHaveBeenCalledWith("suspended-id");
    });
  });

  describe("GET /api/wallets/:assetSymbol", () => {
    it("returns 400 on invalid non-alphanumeric asset symbol", async () => {
      const token = await generateAccessToken({ userId: "alice-id", sessionId: "sess-1" });
      mockValidSession("alice-id");

      const res = await request(app)
        .get("/api/wallets/BTC$!")
        .set("Authorization", `Bearer ${token}`);

      expect(res.status).toBe(400);
      expect(mockWalletService.getOrCreateWalletBySymbol).not.toHaveBeenCalled();
    });

    it("prevents User A from requesting User B's wallet via spoofed params/query", async () => {
      const tokenA = await generateAccessToken({ userId: "user-a", sessionId: "sess-1" });
      mockValidSession("user-a");

      mockWalletService.getOrCreateWalletBySymbol.mockResolvedValue({
        id: "w-btc-a",
        userId: "user-a",
        assetId: "asset-btc",
        available: new Prisma.Decimal(0),
        locked: new Prisma.Decimal(0),
        total: new Prisma.Decimal(0),
        createdAt: new Date("2026-01-01T00:00:00Z"),
        updatedAt: new Date("2026-01-01T00:00:00Z"),
        asset: {
          id: "asset-btc",
          symbol: "BTC",
          name: "Bitcoin",
          type: AssetType.CRYPTO,
          precision: 8,
          isActive: true,
        },
      });

      const res = await request(app)
        .get("/api/wallets/btc?userId=user-b")
        .set("Authorization", `Bearer ${tokenA}`);

      expect(res.status).toBe(200);
      expect(mockWalletService.getOrCreateWalletBySymbol).toHaveBeenCalledWith("user-a", "BTC");
      expect(res.body.data.wallet).toMatchObject({
        userId: "user-a",
        available: "0.00000000",
        locked: "0.00000000",
        total: "0.00000000",
      });
    });

    it("returns 404 when asset does not exist or is inactive without an existing wallet", async () => {
      const token = await generateAccessToken({ userId: "alice-id", sessionId: "sess-1" });
      mockValidSession("alice-id");

      mockWalletService.getOrCreateWalletBySymbol.mockRejectedValueOnce(
        new NotFoundError("Asset 'DOGE' was not found"),
      );
      const resUnknown = await request(app)
        .get("/api/wallets/DOGE")
        .set("Authorization", `Bearer ${token}`);
      expect(resUnknown.status).toBe(404);

      mockWalletService.getOrCreateWalletBySymbol.mockRejectedValueOnce(
        new NotFoundError("Asset 'ETH' is not available for new wallets"),
      );
      const resInactive = await request(app)
        .get("/api/wallets/ETH")
        .set("Authorization", `Bearer ${token}`);
      expect(resInactive.status).toBe(404);
    });
  });
});

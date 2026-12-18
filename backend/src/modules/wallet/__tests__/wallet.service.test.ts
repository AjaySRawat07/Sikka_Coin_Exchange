import { describe, it, expect, vi, beforeEach } from "vitest";
import { AssetType, Prisma, WalletScope } from "@prisma/client";

const mockRepo = vi.hoisted(() => ({
  findAssetBySymbol: vi.fn(),
  findAllByUserId: vi.fn(),
  findByUserAndAsset: vi.fn(),
  create: vi.fn(),
}));

vi.mock("../wallet.repository.js", () => ({
  walletRepository: mockRepo,
}));

import { walletService } from "../wallet.service.js";
import { NotFoundError } from "../../../utils/errors.js";

const inrAsset = {
  id: "asset-inr",
  symbol: "INR",
  name: "Indian Rupee",
  type: AssetType.FIAT,
  precision: 2,
  isActive: true,
};

const btcAsset = {
  id: "asset-btc",
  symbol: "BTC",
  name: "Bitcoin",
  type: AssetType.CRYPTO,
  precision: 8,
  isActive: true,
};

const ethAsset = {
  id: "asset-eth",
  symbol: "ETH",
  name: "Ethereum",
  type: AssetType.CRYPTO,
  precision: 18,
  isActive: true,
};

describe("WalletService", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  describe("getUserWallets", () => {
    it("returns user wallets and preserves 18-decimal precision without float drift", async () => {
      mockRepo.findAllByUserId.mockResolvedValue([
        {
          id: "w-eth",
          userId: "user-1",
          assetId: "asset-eth",
          available: new Prisma.Decimal("1.123456789012345678"),
          locked: new Prisma.Decimal("0.000000000000000001"),
          createdAt: new Date("2026-01-01T00:00:00Z"),
          updatedAt: new Date("2026-01-01T00:00:00Z"),
          asset: ethAsset,
        },
      ]);

      const wallets = await walletService.getUserWallets("user-1");

      expect(mockRepo.findAllByUserId).toHaveBeenCalledWith("user-1");
      expect(wallets).toHaveLength(1);
      expect(wallets[0]?.available).toBeInstanceOf(Prisma.Decimal);
      expect(wallets[0]?.locked).toBeInstanceOf(Prisma.Decimal);
      expect(wallets[0]?.total).toBeInstanceOf(Prisma.Decimal);
      // JS Number would lose precision after ~16 digits; Decimal preserves all 18 places
      expect(wallets[0]?.total.toString()).toBe("1.123456789012345679");
    });
  });

  describe("getOrCreateWalletBySymbol", () => {
    it("normalizes lowercase symbol, creates zero-balance wallet for active asset, and keeps Decimal types", async () => {
      mockRepo.findAssetBySymbol.mockResolvedValue(btcAsset);
      mockRepo.findByUserAndAsset.mockResolvedValue(null);
      mockRepo.create.mockResolvedValue({
        id: "w-btc",
        userId: "user-1",
        assetId: "asset-btc",
        available: new Prisma.Decimal(0),
        locked: new Prisma.Decimal(0),
        createdAt: new Date("2026-01-01T00:00:00Z"),
        updatedAt: new Date("2026-01-01T00:00:00Z"),
        asset: btcAsset,
      });

      const wallet = await walletService.getOrCreateWalletBySymbol("user-1", " btc ");

      expect(mockRepo.findAssetBySymbol).toHaveBeenCalledWith("BTC");
      expect(mockRepo.create).toHaveBeenCalledWith("user-1", "asset-btc", WalletScope.STANDARD);
      expect(wallet.available).toBeInstanceOf(Prisma.Decimal);
      expect(wallet.available.toString()).toBe("0");
      expect(wallet.locked.toString()).toBe("0");
      expect(wallet.total.toString()).toBe("0");
    });

    it("returns existing wallet on repeat request without calling create", async () => {
      mockRepo.findAssetBySymbol.mockResolvedValue(btcAsset);
      mockRepo.findByUserAndAsset.mockResolvedValue({
        id: "w-btc",
        userId: "user-1",
        assetId: "asset-btc",
        available: new Prisma.Decimal("0.50000000"),
        locked: new Prisma.Decimal("0.25000000"),
        createdAt: new Date("2026-01-01T00:00:00Z"),
        updatedAt: new Date("2026-01-01T00:00:00Z"),
        asset: btcAsset,
      });

      const wallet = await walletService.getOrCreateWalletBySymbol("user-1", "BTC");

      expect(mockRepo.create).not.toHaveBeenCalled();
      expect(wallet.id).toBe("w-btc");
      expect(wallet.total.toString()).toBe("0.75");
    });

    it("throws NotFoundError when asset does not exist", async () => {
      mockRepo.findAssetBySymbol.mockResolvedValue(null);

      await expect(walletService.getOrCreateWalletBySymbol("user-1", "DOGE")).rejects.toThrow(
        NotFoundError,
      );
      expect(mockRepo.create).not.toHaveBeenCalled();
    });

    it("rejects creating a NEW wallet for an inactive asset with NotFoundError (404)", async () => {
      mockRepo.findAssetBySymbol.mockResolvedValue({ ...btcAsset, isActive: false });
      mockRepo.findByUserAndAsset.mockResolvedValue(null);

      await expect(walletService.getOrCreateWalletBySymbol("user-1", "BTC")).rejects.toThrow(
        NotFoundError,
      );
      expect(mockRepo.create).not.toHaveBeenCalled();
    });

    it("still allows retrieving an EXISTING wallet even if asset became inactive", async () => {
      const inactiveBtc = { ...btcAsset, isActive: false };
      mockRepo.findAssetBySymbol.mockResolvedValue(inactiveBtc);
      mockRepo.findByUserAndAsset.mockResolvedValue({
        id: "w-btc",
        userId: "user-1",
        assetId: "asset-btc",
        available: new Prisma.Decimal("1.5"),
        locked: new Prisma.Decimal("0"),
        createdAt: new Date("2026-01-01T00:00:00Z"),
        updatedAt: new Date("2026-01-01T00:00:00Z"),
        asset: inactiveBtc,
      });

      const wallet = await walletService.getOrCreateWalletBySymbol("user-1", "BTC");
      expect(wallet.available.toString()).toBe("1.5");
    });

    it("creates only one wallet across two concurrent BTC requests via P2002 recovery", async () => {
      const createdWallet = {
        id: "w-btc-concurrent",
        userId: "user-1",
        assetId: "asset-btc",
        available: new Prisma.Decimal(0),
        locked: new Prisma.Decimal(0),
        createdAt: new Date("2026-01-01T00:00:00Z"),
        updatedAt: new Date("2026-01-01T00:00:00Z"),
        asset: btcAsset,
      };

      const p2002 = new Prisma.PrismaClientKnownRequestError("Unique constraint failed", {
        code: "P2002",
        clientVersion: "6.19.3",
        meta: { target: ["user_id", "asset_id"] },
      });

      mockRepo.findAssetBySymbol.mockResolvedValue(btcAsset);
      mockRepo.findByUserAndAsset
        .mockResolvedValueOnce(null) // req 1 check
        .mockResolvedValueOnce(null) // req 2 check
        .mockResolvedValueOnce(createdWallet); // req 2 fallback lookup after P2002

      mockRepo.create
        .mockResolvedValueOnce(createdWallet) // req 1 wins
        .mockRejectedValueOnce(p2002); // req 2 hits unique constraint

      const [wallet1, wallet2] = await Promise.all([
        walletService.getOrCreateWalletBySymbol("user-1", "BTC"),
        walletService.getOrCreateWalletBySymbol("user-1", "BTC"),
      ]);

      expect(wallet1.id).toBe("w-btc-concurrent");
      expect(wallet2.id).toBe("w-btc-concurrent");
      expect(mockRepo.create).toHaveBeenCalledTimes(2);
    });
  });
});

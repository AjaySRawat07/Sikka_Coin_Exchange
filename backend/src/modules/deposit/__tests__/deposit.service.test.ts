import { describe, it, expect, vi, beforeEach } from "vitest";
import { AssetType, DepositStatus, Prisma } from "@prisma/client";

const mockRepo = vi.hoisted(() => ({
  findAssetBySymbol: vi.fn(),
  findByUserAndIdempotencyKey: vi.fn(),
  findWalletByUserAndAsset: vi.fn(),
  findAllByUserId: vi.fn(),
  findByIdAndUserId: vi.fn(),
  executeCompletedDeposit: vi.fn(),
}));

vi.mock("../deposit.repository.js", () => ({
  depositRepository: mockRepo,
}));

import { depositService } from "../deposit.service.js";
import { BadRequestError, ConflictError, NotFoundError } from "../../../utils/errors.js";

const inrConfig = {
  id: "asset-inr",
  symbol: "INR",
  name: "Indian Rupee",
  type: AssetType.FIAT,
  precision: 2,
  minDeposit: new Prisma.Decimal("100"),
  isActive: true,
};

const ethConfig = {
  id: "asset-eth",
  symbol: "ETH",
  name: "Ethereum",
  type: AssetType.CRYPTO,
  precision: 18,
  minDeposit: new Prisma.Decimal("0.001"),
  isActive: true,
};

const inrAssetSummary = {
  id: "asset-inr",
  symbol: "INR",
  name: "Indian Rupee",
  type: AssetType.FIAT,
  precision: 2,
};

const ethAssetSummary = {
  id: "asset-eth",
  symbol: "ETH",
  name: "Ethereum",
  type: AssetType.CRYPTO,
  precision: 18,
};

describe("DepositService", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  describe("createDeposit", () => {
    it("creates a completed deposit, computes wallet total with Decimal precision, and trims inputs", async () => {
      mockRepo.findAssetBySymbol.mockResolvedValue(ethConfig);
      mockRepo.findByUserAndIdempotencyKey.mockResolvedValue(null);
      mockRepo.executeCompletedDeposit.mockResolvedValue({
        deposit: {
          id: "dep-1",
          userId: "user-1",
          walletId: "w-eth",
          amount: new Prisma.Decimal("1.123456789012345678"),
          status: DepositStatus.COMPLETED,
          idempotencyKey: "req-eth-1",
          failureReason: null,
          completedAt: new Date("2026-01-01T00:00:00Z"),
          createdAt: new Date("2026-01-01T00:00:00Z"),
          updatedAt: new Date("2026-01-01T00:00:00Z"),
          wallet: { asset: ethAssetSummary },
        },
        wallet: {
          id: "w-eth",
          userId: "user-1",
          assetId: "asset-eth",
          available: new Prisma.Decimal("1.123456789012345678"),
          locked: new Prisma.Decimal("0.000000000000000001"),
          createdAt: new Date("2026-01-01T00:00:00Z"),
          updatedAt: new Date("2026-01-01T00:00:00Z"),
          asset: { ...ethAssetSummary, isActive: true },
        },
      });

      const result = await depositService.createDeposit({
        userId: "user-1",
        assetSymbol: " eth ",
        amount: "1.123456789012345678",
        idempotencyKey: " req-eth-1 ",
      });

      expect(mockRepo.findAssetBySymbol).toHaveBeenCalledWith("ETH");
      expect(mockRepo.executeCompletedDeposit).toHaveBeenCalledWith({
        userId: "user-1",
        assetId: "asset-eth",
        assetSymbol: "ETH",
        amount: new Prisma.Decimal("1.123456789012345678"),
        idempotencyKey: "req-eth-1",
      });
      expect(result.idempotentReplay).toBe(false);
      expect(result.wallet.total.toString()).toBe("1.123456789012345679");
    });

    it("throws NotFoundError when asset does not exist", async () => {
      mockRepo.findAssetBySymbol.mockResolvedValue(null);

      await expect(
        depositService.createDeposit({
          userId: "user-1",
          assetSymbol: "DOGE",
          amount: "100",
          idempotencyKey: "req-1",
        }),
      ).rejects.toThrow(NotFoundError);
      expect(mockRepo.executeCompletedDeposit).not.toHaveBeenCalled();
    });

    it("rejects new deposit for an inactive asset", async () => {
      mockRepo.findAssetBySymbol.mockResolvedValue({ ...inrConfig, isActive: false });
      mockRepo.findByUserAndIdempotencyKey.mockResolvedValue(null);

      await expect(
        depositService.createDeposit({
          userId: "user-1",
          assetSymbol: "INR",
          amount: "500",
          idempotencyKey: "req-inactive",
        }),
      ).rejects.toThrow(BadRequestError);
      expect(mockRepo.executeCompletedDeposit).not.toHaveBeenCalled();
    });

    it("rejects deposit amount exceeding asset precision without rounding", async () => {
      mockRepo.findAssetBySymbol.mockResolvedValue(inrConfig);
      mockRepo.findByUserAndIdempotencyKey.mockResolvedValue(null);

      await expect(
        depositService.createDeposit({
          userId: "user-1",
          assetSymbol: "INR",
          amount: "100.123",
          idempotencyKey: "req-precision",
        }),
      ).rejects.toThrow(BadRequestError);
      expect(mockRepo.executeCompletedDeposit).not.toHaveBeenCalled();
    });

    it("rejects deposit amount below minimum deposit", async () => {
      mockRepo.findAssetBySymbol.mockResolvedValue(inrConfig);
      mockRepo.findByUserAndIdempotencyKey.mockResolvedValue(null);

      await expect(
        depositService.createDeposit({
          userId: "user-1",
          assetSymbol: "INR",
          amount: "99.99",
          idempotencyKey: "req-min",
        }),
      ).rejects.toThrow(BadRequestError);
      expect(mockRepo.executeCompletedDeposit).not.toHaveBeenCalled();
    });

    it("rejects zero or negative amount", async () => {
      await expect(
        depositService.createDeposit({
          userId: "user-1",
          assetSymbol: "INR",
          amount: "0",
          idempotencyKey: "req-zero",
        }),
      ).rejects.toThrow(BadRequestError);
      expect(mockRepo.findAssetBySymbol).not.toHaveBeenCalled();
    });

    it("replays existing deposit cleanly when idempotency key and numeric amount match", async () => {
      const existingDeposit = {
        id: "dep-1",
        userId: "user-1",
        walletId: "w-inr",
        amount: new Prisma.Decimal("10000"),
        status: DepositStatus.COMPLETED,
        idempotencyKey: "req-retry",
        failureReason: null,
        completedAt: new Date("2026-01-01T00:00:00Z"),
        createdAt: new Date("2026-01-01T00:00:00Z"),
        updatedAt: new Date("2026-01-01T00:00:00Z"),
        wallet: { asset: inrAssetSummary },
      };

      mockRepo.findAssetBySymbol.mockResolvedValue(inrConfig);
      mockRepo.findByUserAndIdempotencyKey.mockResolvedValue(existingDeposit);
      mockRepo.findWalletByUserAndAsset.mockResolvedValue({
        id: "w-inr",
        userId: "user-1",
        assetId: "asset-inr",
        available: new Prisma.Decimal("10000.00"),
        locked: new Prisma.Decimal("0"),
        createdAt: new Date("2026-01-01T00:00:00Z"),
        updatedAt: new Date("2026-01-01T00:00:00Z"),
        asset: { ...inrAssetSummary, isActive: true },
      });

      const result = await depositService.createDeposit({
        userId: "user-1",
        assetSymbol: "INR",
        amount: "10000.00",
        idempotencyKey: "req-retry",
      });

      expect(result.idempotentReplay).toBe(true);
      expect(result.deposit.id).toBe("dep-1");
      expect(mockRepo.executeCompletedDeposit).not.toHaveBeenCalled();
    });

    it("throws ConflictError when reusing an idempotency key with a different amount or asset", async () => {
      mockRepo.findAssetBySymbol.mockResolvedValue(inrConfig);
      mockRepo.findByUserAndIdempotencyKey.mockResolvedValue({
        id: "dep-1",
        userId: "user-1",
        walletId: "w-inr",
        amount: new Prisma.Decimal("10000"),
        status: DepositStatus.COMPLETED,
        idempotencyKey: "req-dup",
        failureReason: null,
        completedAt: new Date("2026-01-01T00:00:00Z"),
        createdAt: new Date("2026-01-01T00:00:00Z"),
        updatedAt: new Date("2026-01-01T00:00:00Z"),
        wallet: { asset: inrAssetSummary },
      });

      await expect(
        depositService.createDeposit({
          userId: "user-1",
          assetSymbol: "INR",
          amount: "5000",
          idempotencyKey: "req-dup",
        }),
      ).rejects.toThrow(ConflictError);

      mockRepo.findAssetBySymbol.mockResolvedValue(ethConfig);
      await expect(
        depositService.createDeposit({
          userId: "user-1",
          assetSymbol: "ETH",
          amount: "10000",
          idempotencyKey: "req-dup",
        }),
      ).rejects.toThrow(ConflictError);
    });

    it("recovers cleanly on concurrent P2002 race and returns replay for matching request", async () => {
      const p2002 = new Prisma.PrismaClientKnownRequestError("Unique constraint failed", {
        code: "P2002",
        clientVersion: "6.19.3",
        meta: { target: ["user_id", "idempotency_key"] },
      });

      const winningDeposit = {
        id: "dep-race",
        userId: "user-1",
        walletId: "w-inr",
        amount: new Prisma.Decimal("10000"),
        status: DepositStatus.COMPLETED,
        idempotencyKey: "req-race",
        failureReason: null,
        completedAt: new Date("2026-01-01T00:00:00Z"),
        createdAt: new Date("2026-01-01T00:00:00Z"),
        updatedAt: new Date("2026-01-01T00:00:00Z"),
        wallet: { asset: inrAssetSummary },
      };

      mockRepo.findAssetBySymbol.mockResolvedValue(inrConfig);
      mockRepo.findByUserAndIdempotencyKey
        .mockResolvedValueOnce(null)
        .mockResolvedValueOnce(winningDeposit);
      mockRepo.executeCompletedDeposit.mockRejectedValueOnce(p2002);
      mockRepo.findWalletByUserAndAsset.mockResolvedValue({
        id: "w-inr",
        userId: "user-1",
        assetId: "asset-inr",
        available: new Prisma.Decimal("10000"),
        locked: new Prisma.Decimal("0"),
        createdAt: new Date("2026-01-01T00:00:00Z"),
        updatedAt: new Date("2026-01-01T00:00:00Z"),
        asset: { ...inrAssetSummary, isActive: true },
      });

      const result = await depositService.createDeposit({
        userId: "user-1",
        assetSymbol: "INR",
        amount: "10000.00",
        idempotencyKey: "req-race",
      });

      expect(result.idempotentReplay).toBe(true);
      expect(result.deposit.id).toBe("dep-race");
    });
  });

  describe("getUserDeposits & getUserDepositById", () => {
    it("queries strictly by userId and throws NotFoundError when missing or owned by another user", async () => {
      mockRepo.findAllByUserId.mockResolvedValue([]);
      expect(await depositService.getUserDeposits("user-1")).toEqual([]);
      expect(mockRepo.findAllByUserId).toHaveBeenCalledWith("user-1");

      mockRepo.findByIdAndUserId.mockResolvedValue(null);
      await expect(depositService.getUserDepositById("user-1", "dep-other")).rejects.toThrow(
        NotFoundError,
      );
      expect(mockRepo.findByIdAndUserId).toHaveBeenCalledWith("dep-other", "user-1");
    });
  });
});

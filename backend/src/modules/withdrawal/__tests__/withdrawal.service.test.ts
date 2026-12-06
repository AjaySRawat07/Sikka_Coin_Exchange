import { describe, it, expect, vi, beforeEach } from "vitest";
import { AssetType, Prisma, WithdrawalStatus } from "@prisma/client";

const mockRepo = vi.hoisted(() => ({
  findAssetBySymbol: vi.fn(),
  findByUserAndIdempotencyKey: vi.fn(),
  findWalletByUserAndAsset: vi.fn(),
  findAllByUserId: vi.fn(),
  findByIdAndUserId: vi.fn(),
  requestWithdrawal: vi.fn(),
  completeWithdrawal: vi.fn(),
  failWithdrawal: vi.fn(),
}));

vi.mock("../withdrawal.repository.js", () => ({
  withdrawalRepository: mockRepo,
}));

import { withdrawalService } from "../withdrawal.service.js";
import { BadRequestError, ConflictError, NotFoundError } from "../../../utils/errors.js";

const inrConfig = {
  id: "asset-inr",
  symbol: "INR",
  name: "Indian Rupee",
  type: AssetType.FIAT,
  precision: 2,
  minWithdrawal: new Prisma.Decimal("100"),
  isActive: true,
};

const btcConfig = {
  id: "asset-btc",
  symbol: "BTC",
  name: "Bitcoin",
  type: AssetType.CRYPTO,
  precision: 8,
  minWithdrawal: new Prisma.Decimal("0.0005"),
  isActive: true,
};

const inrSummary = {
  id: "asset-inr",
  symbol: "INR",
  name: "Indian Rupee",
  type: AssetType.FIAT,
  precision: 2,
};

describe("WithdrawalService", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  describe("requestWithdrawal", () => {
    it("normalizes inputs, locks funds via repository, and computes wallet total", async () => {
      mockRepo.findAssetBySymbol.mockResolvedValue(inrConfig);
      mockRepo.findByUserAndIdempotencyKey.mockResolvedValue(null);
      mockRepo.requestWithdrawal.mockResolvedValue({
        withdrawal: {
          id: "wd-1",
          userId: "user-1",
          walletId: "w-inr",
          amount: new Prisma.Decimal("2000"),
          destinationAddress: "upi@bank",
          status: WithdrawalStatus.PENDING,
          idempotencyKey: "req-1",
          failureReason: null,
          completedAt: null,
          failedAt: null,
          createdAt: new Date("2026-01-01T00:00:00Z"),
          updatedAt: new Date("2026-01-01T00:00:00Z"),
          wallet: { asset: inrSummary },
        },
        wallet: {
          id: "w-inr",
          userId: "user-1",
          assetId: "asset-inr",
          available: new Prisma.Decimal("8000"),
          locked: new Prisma.Decimal("2000"),
          createdAt: new Date("2026-01-01T00:00:00Z"),
          updatedAt: new Date("2026-01-01T00:00:00Z"),
          asset: { ...inrSummary, isActive: true },
        },
      });

      const res = await withdrawalService.requestWithdrawal({
        userId: "user-1",
        assetSymbol: " inr ",
        amount: "2000.00",
        destinationAddress: " upi@bank ",
        idempotencyKey: " req-1 ",
      });

      expect(mockRepo.requestWithdrawal).toHaveBeenCalledWith({
        userId: "user-1",
        assetId: "asset-inr",
        assetSymbol: "INR",
        amount: new Prisma.Decimal("2000.00"),
        destinationAddress: "upi@bank",
        idempotencyKey: "req-1",
      });
      expect(res.idempotentReplay).toBe(false);
      expect(res.wallet.total.toString()).toBe("10000");
    });

    it("rejects unknown asset (404), inactive asset, precision overflow, and below minWithdrawal", async () => {
      mockRepo.findAssetBySymbol.mockResolvedValueOnce(null);
      await expect(
        withdrawalService.requestWithdrawal({
          userId: "u-1",
          assetSymbol: "DOGE",
          amount: "100",
          destinationAddress: "addr",
          idempotencyKey: "k-1",
        }),
      ).rejects.toThrow(NotFoundError);

      mockRepo.findAssetBySymbol.mockResolvedValue({ ...inrConfig, isActive: false });
      mockRepo.findByUserAndIdempotencyKey.mockResolvedValue(null);
      await expect(
        withdrawalService.requestWithdrawal({
          userId: "u-1",
          assetSymbol: "INR",
          amount: "500",
          destinationAddress: "upi@bank",
          idempotencyKey: "k-2",
        }),
      ).rejects.toThrow(BadRequestError);

      mockRepo.findAssetBySymbol.mockResolvedValue(inrConfig);
      await expect(
        withdrawalService.requestWithdrawal({
          userId: "u-1",
          assetSymbol: "INR",
          amount: "500.123",
          destinationAddress: "upi@bank",
          idempotencyKey: "k-3",
        }),
      ).rejects.toThrow(BadRequestError);

      await expect(
        withdrawalService.requestWithdrawal({
          userId: "u-1",
          assetSymbol: "INR",
          amount: "50",
          destinationAddress: "upi@bank",
          idempotencyKey: "k-4",
        }),
      ).rejects.toThrow(BadRequestError);

      expect(mockRepo.requestWithdrawal).not.toHaveBeenCalled();
    });

    it("replays identical retry and throws ConflictError when amount, asset, or destinationAddress differs", async () => {
      const existing = {
        id: "wd-1",
        userId: "u-1",
        walletId: "w-inr",
        amount: new Prisma.Decimal("2000"),
        destinationAddress: "upi@bank-a",
        status: WithdrawalStatus.PENDING,
        idempotencyKey: "k-dup",
        failureReason: null,
        completedAt: null,
        failedAt: null,
        createdAt: new Date("2026-01-01T00:00:00Z"),
        updatedAt: new Date("2026-01-01T00:00:00Z"),
        wallet: { asset: inrSummary },
      };

      mockRepo.findAssetBySymbol.mockResolvedValue(inrConfig);
      mockRepo.findByUserAndIdempotencyKey.mockResolvedValue(existing);
      mockRepo.findWalletByUserAndAsset.mockResolvedValue({
        id: "w-inr",
        userId: "u-1",
        assetId: "asset-inr",
        available: new Prisma.Decimal("8000"),
        locked: new Prisma.Decimal("2000"),
        createdAt: new Date("2026-01-01T00:00:00Z"),
        updatedAt: new Date("2026-01-01T00:00:00Z"),
        asset: { ...inrSummary, isActive: true },
      });

      const replay = await withdrawalService.requestWithdrawal({
        userId: "u-1",
        assetSymbol: "INR",
        amount: "2000.00",
        destinationAddress: "upi@bank-a",
        idempotencyKey: "k-dup",
      });
      expect(replay.idempotentReplay).toBe(true);
      expect(mockRepo.requestWithdrawal).not.toHaveBeenCalled();

      // Different destinationAddress -> 409
      await expect(
        withdrawalService.requestWithdrawal({
          userId: "u-1",
          assetSymbol: "INR",
          amount: "2000.00",
          destinationAddress: "upi@bank-b",
          idempotencyKey: "k-dup",
        }),
      ).rejects.toThrow(ConflictError);

      // Different amount -> 409
      await expect(
        withdrawalService.requestWithdrawal({
          userId: "u-1",
          assetSymbol: "INR",
          amount: "3000.00",
          destinationAddress: "upi@bank-a",
          idempotencyKey: "k-dup",
        }),
      ).rejects.toThrow(ConflictError);

      // Different asset -> 409
      mockRepo.findAssetBySymbol.mockResolvedValue(btcConfig);
      await expect(
        withdrawalService.requestWithdrawal({
          userId: "u-1",
          assetSymbol: "BTC",
          amount: "2000",
          destinationAddress: "upi@bank-a",
          idempotencyKey: "k-dup",
        }),
      ).rejects.toThrow(ConflictError);
    });

    it("recovers from concurrent P2002 race on idempotency key", async () => {
      const p2002 = new Prisma.PrismaClientKnownRequestError("Unique constraint failed", {
        code: "P2002",
        clientVersion: "6.19.3",
        meta: { target: ["user_id", "idempotency_key"] },
      });

      const winning = {
        id: "wd-race",
        userId: "u-1",
        walletId: "w-inr",
        amount: new Prisma.Decimal("2000"),
        destinationAddress: "upi@bank",
        status: WithdrawalStatus.PENDING,
        idempotencyKey: "k-race",
        failureReason: null,
        completedAt: null,
        failedAt: null,
        createdAt: new Date("2026-01-01T00:00:00Z"),
        updatedAt: new Date("2026-01-01T00:00:00Z"),
        wallet: { asset: inrSummary },
      };

      mockRepo.findAssetBySymbol.mockResolvedValue(inrConfig);
      mockRepo.findByUserAndIdempotencyKey
        .mockResolvedValueOnce(null)
        .mockResolvedValueOnce(winning);
      mockRepo.requestWithdrawal.mockRejectedValueOnce(p2002);
      mockRepo.findWalletByUserAndAsset.mockResolvedValue({
        id: "w-inr",
        userId: "u-1",
        assetId: "asset-inr",
        available: new Prisma.Decimal("8000"),
        locked: new Prisma.Decimal("2000"),
        createdAt: new Date("2026-01-01T00:00:00Z"),
        updatedAt: new Date("2026-01-01T00:00:00Z"),
        asset: { ...inrSummary, isActive: true },
      });

      const res = await withdrawalService.requestWithdrawal({
        userId: "u-1",
        assetSymbol: "INR",
        amount: "2000",
        destinationAddress: "upi@bank",
        idempotencyKey: "k-race",
      });
      expect(res.idempotentReplay).toBe(true);
      expect(res.withdrawal.id).toBe("wd-race");
    });
  });

  describe("getUserWithdrawals, getUserWithdrawalById & settlement transitions", () => {
    it("enforces ownership on reads and requires non-empty reason on failWithdrawal", async () => {
      mockRepo.findAllByUserId.mockResolvedValue([]);
      expect(await withdrawalService.getUserWithdrawals("u-1")).toEqual([]);

      mockRepo.findByIdAndUserId.mockResolvedValue(null);
      await expect(withdrawalService.getUserWithdrawalById("u-1", "wd-other")).rejects.toThrow(
        NotFoundError,
      );

      await expect(withdrawalService.failWithdrawal("wd-1", "   ")).rejects.toThrow(BadRequestError);
      expect(mockRepo.failWithdrawal).not.toHaveBeenCalled();

      mockRepo.completeWithdrawal.mockResolvedValue({
        withdrawal: {
          id: "wd-1",
          userId: "u-1",
          walletId: "w-inr",
          amount: new Prisma.Decimal("2000"),
          destinationAddress: "upi@bank",
          status: WithdrawalStatus.COMPLETED,
          idempotencyKey: "k-1",
          failureReason: null,
          completedAt: new Date(),
          failedAt: null,
          createdAt: new Date(),
          updatedAt: new Date(),
          wallet: { asset: inrSummary },
        },
        wallet: {
          id: "w-inr",
          userId: "u-1",
          assetId: "asset-inr",
          available: new Prisma.Decimal("8000"),
          locked: new Prisma.Decimal("0"),
          createdAt: new Date(),
          updatedAt: new Date(),
          asset: { ...inrSummary, isActive: true },
        },
      });

      const settled = await withdrawalService.completeWithdrawal("wd-1");
      expect(settled.wallet.total.toString()).toBe("8000");
    });
  });
});

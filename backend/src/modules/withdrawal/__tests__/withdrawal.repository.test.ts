import { describe, it, expect, vi, beforeEach } from "vitest";
import { AssetType, LedgerEntryType, Prisma, WithdrawalStatus } from "@prisma/client";

const mockTx = vi.hoisted(() => ({
  $queryRaw: vi.fn(),
  withdrawal: {
    findUnique: vi.fn(),
    create: vi.fn(),
    update: vi.fn(),
  },
  wallet: {
    findUnique: vi.fn(),
    update: vi.fn(),
  },
  ledgerEntry: {
    create: vi.fn(),
  },
}));

const mockPrisma = vi.hoisted(() => ({
  $transaction: vi.fn((cb: (tx: typeof mockTx) => unknown) => cb(mockTx)),
}));

vi.mock("../../../config/prisma.js", () => ({
  default: mockPrisma,
  prisma: mockPrisma,
}));

import { withdrawalRepository } from "../withdrawal.repository.js";
import { BadRequestError, ConflictError, NotFoundError } from "../../../utils/errors.js";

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

describe("WithdrawalRepository", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockPrisma.$transaction.mockImplementation((cb: (tx: typeof mockTx) => unknown) => cb(mockTx));
  });

  describe("requestWithdrawal", () => {
    it("locks wallet FOR UPDATE, moves available to locked, creates PENDING withdrawal, and writes WITHDRAWAL_LOCK ledger entry", async () => {
      mockTx.withdrawal.findUnique.mockResolvedValue(null);
      mockTx.$queryRaw.mockResolvedValue([
        {
          id: "w-eth",
          available: new Prisma.Decimal("1.123456789012345678"),
          locked: new Prisma.Decimal("0"),
        },
      ]);
      mockTx.withdrawal.create.mockResolvedValue({
        id: "wd-1",
        userId: "user-1",
        walletId: "w-eth",
        amount: new Prisma.Decimal("0.000000000000000001"),
        destinationAddress: "0xabc123",
        status: WithdrawalStatus.PENDING,
        idempotencyKey: "wd-key-1",
        failureReason: null,
        completedAt: null,
        failedAt: null,
        createdAt: new Date("2026-01-01T00:00:00Z"),
        updatedAt: new Date("2026-01-01T00:00:00Z"),
        wallet: { asset: ethAssetSummary },
      });
      mockTx.wallet.update.mockResolvedValue({
        id: "w-eth",
        userId: "user-1",
        assetId: "asset-eth",
        available: new Prisma.Decimal("1.123456789012345677"),
        locked: new Prisma.Decimal("0.000000000000000001"),
        createdAt: new Date("2026-01-01T00:00:00Z"),
        updatedAt: new Date("2026-01-01T00:00:00Z"),
        asset: { ...ethAssetSummary, isActive: true },
      });
      mockTx.ledgerEntry.create.mockResolvedValue({ id: "le-1" });

      const result = await withdrawalRepository.requestWithdrawal({
        userId: "user-1",
        assetId: "asset-eth",
        assetSymbol: "ETH",
        amount: new Prisma.Decimal("0.000000000000000001"),
        destinationAddress: "0xabc123",
        idempotencyKey: "wd-key-1",
      });

      expect(mockTx.$queryRaw).toHaveBeenCalledTimes(1);
      expect(mockTx.wallet.update).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id: "w-eth" },
          data: {
            available: new Prisma.Decimal("1.123456789012345677"),
            locked: new Prisma.Decimal("0.000000000000000001"),
          },
        }),
      );

      const ledgerData = mockTx.ledgerEntry.create.mock.calls[0]?.[0]?.data;
      expect(ledgerData).toMatchObject({
        walletId: "w-eth",
        entryType: LedgerEntryType.WITHDRAWAL_LOCK,
        referenceType: "WITHDRAWAL",
        referenceId: "wd-1",
        idempotencyKey: "withdrawal:wd-1:lock",
      });
      expect(ledgerData.availableDelta.toString()).toBe("-1e-18");
      expect(ledgerData.lockedDelta.toString()).toBe("1e-18");
      expect(ledgerData.availableAfter.toString()).toBe("1.123456789012345677");
      expect(ledgerData.lockedAfter.toString()).toBe("1e-18");
      expect(result.withdrawal.status).toBe(WithdrawalStatus.PENDING);
    });

    it("throws BadRequestError without mutating balances when wallet is missing or balance is insufficient", async () => {
      mockTx.withdrawal.findUnique.mockResolvedValue(null);
      mockTx.$queryRaw.mockResolvedValueOnce([]);
      await expect(
        withdrawalRepository.requestWithdrawal({
          userId: "user-1",
          assetId: "asset-inr",
          assetSymbol: "INR",
          amount: new Prisma.Decimal("2000"),
          destinationAddress: "upi@bank",
          idempotencyKey: "k-missing",
        }),
      ).rejects.toThrow(BadRequestError);

      mockTx.$queryRaw.mockResolvedValueOnce([
        { id: "w-inr", available: new Prisma.Decimal("1500"), locked: new Prisma.Decimal("500") },
      ]);
      await expect(
        withdrawalRepository.requestWithdrawal({
          userId: "user-1",
          assetId: "asset-inr",
          assetSymbol: "INR",
          amount: new Prisma.Decimal("2000"),
          destinationAddress: "upi@bank",
          idempotencyKey: "k-low",
        }),
      ).rejects.toThrow(BadRequestError);

      expect(mockTx.withdrawal.create).not.toHaveBeenCalled();
      expect(mockTx.wallet.update).not.toHaveBeenCalled();
      expect(mockTx.ledgerEntry.create).not.toHaveBeenCalled();
    });

    it("returns existingInTx when concurrent retry commits first while wallet is locked", async () => {
      const existing = {
        id: "wd-winner",
        userId: "user-1",
        walletId: "w-inr",
        amount: new Prisma.Decimal("600"),
        destinationAddress: "upi@bank",
        status: WithdrawalStatus.PENDING,
        idempotencyKey: "k-storm",
        failureReason: null,
        completedAt: null,
        failedAt: null,
        createdAt: new Date("2026-01-01T00:00:00Z"),
        updatedAt: new Date("2026-01-01T00:00:00Z"),
        wallet: { asset: inrAssetSummary },
      };
      const currentWallet = {
        id: "w-inr",
        userId: "user-1",
        assetId: "asset-inr",
        available: new Prisma.Decimal("400"),
        locked: new Prisma.Decimal("600"),
        createdAt: new Date("2026-01-01T00:00:00Z"),
        updatedAt: new Date("2026-01-01T00:00:00Z"),
        asset: { ...inrAssetSummary, isActive: true },
      };

      mockTx.$queryRaw.mockResolvedValueOnce([
        { id: "w-inr", available: new Prisma.Decimal("400"), locked: new Prisma.Decimal("600") },
      ]);
      mockTx.withdrawal.findUnique.mockResolvedValueOnce(existing);
      mockTx.wallet.findUnique.mockResolvedValueOnce(currentWallet);

      const res = await withdrawalRepository.requestWithdrawal({
        userId: "user-1",
        assetId: "asset-inr",
        assetSymbol: "INR",
        amount: new Prisma.Decimal("600"),
        destinationAddress: "upi@bank",
        idempotencyKey: "k-storm",
      });

      expect(res.alreadyExisted).toBe(true);
      expect(res.withdrawal.id).toBe("wd-winner");
      expect(mockTx.withdrawal.create).not.toHaveBeenCalled();
    });
  });

  describe("completeWithdrawal & failWithdrawal", () => {
    it("completes a PENDING withdrawal by deducting locked balance and recording WITHDRAWAL_COMPLETE", async () => {
      mockTx.$queryRaw
        .mockResolvedValueOnce([
          {
            id: "wd-1",
            wallet_id: "w-inr",
            amount: new Prisma.Decimal("2000"),
            status: WithdrawalStatus.PENDING,
          },
        ])
        .mockResolvedValueOnce([
          {
            id: "w-inr",
            available: new Prisma.Decimal("8000"),
            locked: new Prisma.Decimal("2000"),
          },
        ]);

      mockTx.withdrawal.update.mockResolvedValue({
        id: "wd-1",
        userId: "user-1",
        walletId: "w-inr",
        amount: new Prisma.Decimal("2000"),
        destinationAddress: "upi@bank",
        status: WithdrawalStatus.COMPLETED,
        idempotencyKey: "k-1",
        failureReason: null,
        completedAt: new Date("2026-01-01T00:01:00Z"),
        failedAt: null,
        createdAt: new Date("2026-01-01T00:00:00Z"),
        updatedAt: new Date("2026-01-01T00:01:00Z"),
        wallet: { asset: inrAssetSummary },
      });
      mockTx.wallet.update.mockResolvedValue({
        id: "w-inr",
        userId: "user-1",
        assetId: "asset-inr",
        available: new Prisma.Decimal("8000"),
        locked: new Prisma.Decimal("0"),
        createdAt: new Date("2026-01-01T00:00:00Z"),
        updatedAt: new Date("2026-01-01T00:01:00Z"),
        asset: { ...inrAssetSummary, isActive: true },
      });
      mockTx.ledgerEntry.create.mockResolvedValue({ id: "le-2" });

      const res = await withdrawalRepository.completeWithdrawal("wd-1");

      expect(res.withdrawal.status).toBe(WithdrawalStatus.COMPLETED);
      expect(mockTx.wallet.update).toHaveBeenCalledWith(
        expect.objectContaining({
          data: {
            available: new Prisma.Decimal("8000"),
            locked: new Prisma.Decimal("0"),
          },
        }),
      );
      expect(mockTx.ledgerEntry.create.mock.calls[0]?.[0]?.data).toMatchObject({
        entryType: LedgerEntryType.WITHDRAWAL_COMPLETE,
        availableDelta: new Prisma.Decimal("0"),
        lockedDelta: new Prisma.Decimal("-2000"),
        availableAfter: new Prisma.Decimal("8000"),
        lockedAfter: new Prisma.Decimal("0"),
        idempotencyKey: "withdrawal:wd-1:complete",
      });
    });

    it("fails a PENDING withdrawal by releasing locked funds back to available and recording WITHDRAWAL_RELEASE", async () => {
      mockTx.$queryRaw
        .mockResolvedValueOnce([
          {
            id: "wd-1",
            wallet_id: "w-inr",
            amount: new Prisma.Decimal("2000"),
            status: WithdrawalStatus.PENDING,
          },
        ])
        .mockResolvedValueOnce([
          {
            id: "w-inr",
            available: new Prisma.Decimal("8000"),
            locked: new Prisma.Decimal("2000"),
          },
        ]);

      mockTx.withdrawal.update.mockResolvedValue({
        id: "wd-1",
        userId: "user-1",
        walletId: "w-inr",
        amount: new Prisma.Decimal("2000"),
        destinationAddress: "upi@bank",
        status: WithdrawalStatus.FAILED,
        idempotencyKey: "k-1",
        failureReason: "Bank payout rejected",
        completedAt: null,
        failedAt: new Date("2026-01-01T00:01:00Z"),
        createdAt: new Date("2026-01-01T00:00:00Z"),
        updatedAt: new Date("2026-01-01T00:01:00Z"),
        wallet: { asset: inrAssetSummary },
      });
      mockTx.wallet.update.mockResolvedValue({
        id: "w-inr",
        userId: "user-1",
        assetId: "asset-inr",
        available: new Prisma.Decimal("10000"),
        locked: new Prisma.Decimal("0"),
        createdAt: new Date("2026-01-01T00:00:00Z"),
        updatedAt: new Date("2026-01-01T00:01:00Z"),
        asset: { ...inrAssetSummary, isActive: true },
      });
      mockTx.ledgerEntry.create.mockResolvedValue({ id: "le-3" });

      const res = await withdrawalRepository.failWithdrawal("wd-1", "Bank payout rejected");

      expect(res.withdrawal.status).toBe(WithdrawalStatus.FAILED);
      expect(mockTx.wallet.update).toHaveBeenCalledWith(
        expect.objectContaining({
          data: {
            available: new Prisma.Decimal("10000"),
            locked: new Prisma.Decimal("0"),
          },
        }),
      );
      expect(mockTx.ledgerEntry.create.mock.calls[0]?.[0]?.data).toMatchObject({
        entryType: LedgerEntryType.WITHDRAWAL_RELEASE,
        availableDelta: new Prisma.Decimal("2000"),
        lockedDelta: new Prisma.Decimal("-2000"),
        availableAfter: new Prisma.Decimal("10000"),
        lockedAfter: new Prisma.Decimal("0"),
        idempotencyKey: "withdrawal:wd-1:release",
      });
    });

    it("throws NotFoundError for missing withdrawal and ConflictError if already settled", async () => {
      mockTx.$queryRaw.mockResolvedValueOnce([]);
      await expect(withdrawalRepository.completeWithdrawal("missing")).rejects.toThrow(NotFoundError);

      mockTx.$queryRaw.mockResolvedValueOnce([
        {
          id: "wd-1",
          wallet_id: "w-inr",
          amount: new Prisma.Decimal("2000"),
          status: WithdrawalStatus.COMPLETED,
        },
      ]);
      await expect(withdrawalRepository.failWithdrawal("wd-1", "Too late")).rejects.toThrow(
        ConflictError,
      );
      expect(mockTx.wallet.update).not.toHaveBeenCalled();
    });
  });
});

import { describe, it, expect, vi, beforeEach } from "vitest";
import { Prisma } from "@prisma/client";

const mockTx = vi.hoisted(() => ({
  $queryRaw: vi.fn(),
}));

const mockPrisma = vi.hoisted(() => ({
  $transaction: vi.fn((cb: (tx: typeof mockTx) => unknown) => cb(mockTx)),
}));

vi.mock("../../../config/prisma.js", () => ({
  default: mockPrisma,
  prisma: mockPrisma,
}));

import { walletReconciliationService } from "../wallet.reconciliation.js";
import { NotFoundError } from "../../../utils/errors.js";

describe("WalletReconciliationService", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockPrisma.$transaction.mockImplementation((cb: (tx: typeof mockTx) => unknown) => cb(mockTx));
  });

  describe("reconcileWallet", () => {
    it("reports balanced when wallet available and locked match ledger delta sums to 18 decimals", async () => {
      mockTx.$queryRaw.mockResolvedValue([
        {
          walletId: "w-eth",
          userId: "user-1",
          assetSymbol: "ETH",
          walletAvailable: new Prisma.Decimal("1.123456789012345677"),
          walletLocked: new Prisma.Decimal("0.000000000000000001"),
          ledgerAvailableSum: new Prisma.Decimal("1.123456789012345677"),
          ledgerLockedSum: new Prisma.Decimal("0.000000000000000001"),
        },
      ]);

      const report = await walletReconciliationService.reconcileWallet("w-eth");

      expect(report.isBalanced).toBe(true);
      expect(report.availableDrift.isZero()).toBe(true);
      expect(report.lockedDrift.isZero()).toBe(true);
    });

    it("detects exact available and locked drift when wallet diverges from ledger entries", async () => {
      mockTx.$queryRaw.mockResolvedValue([
        {
          walletId: "w-inr",
          userId: "user-1",
          assetSymbol: "INR",
          walletAvailable: new Prisma.Decimal("10000.00"),
          walletLocked: new Prisma.Decimal("2000.00"),
          ledgerAvailableSum: new Prisma.Decimal("8000.00"),
          ledgerLockedSum: new Prisma.Decimal("2500.00"),
        },
      ]);

      const report = await walletReconciliationService.reconcileWallet("w-inr");

      expect(report.isBalanced).toBe(false);
      expect(report.availableDrift.toString()).toBe("2000");
      expect(report.lockedDrift.toString()).toBe("-500");
    });

    it("throws NotFoundError when wallet does not exist", async () => {
      mockTx.$queryRaw.mockResolvedValue([]);

      await expect(walletReconciliationService.reconcileWallet("missing")).rejects.toThrow(
        NotFoundError,
      );
    });
  });

  describe("findMismatchedWallets", () => {
    it("returns empty list when all wallets match ledger sums and maps drifted rows otherwise", async () => {
      mockTx.$queryRaw.mockResolvedValueOnce([]);
      expect(await walletReconciliationService.findMismatchedWallets()).toEqual([]);

      mockTx.$queryRaw.mockResolvedValueOnce([
        {
          walletId: "w-btc",
          userId: "user-2",
          assetSymbol: "BTC",
          walletAvailable: new Prisma.Decimal("0.5"),
          walletLocked: new Prisma.Decimal("0"),
          ledgerAvailableSum: new Prisma.Decimal("0.4"),
          ledgerLockedSum: new Prisma.Decimal("0"),
        },
      ]);

      const mismatches = await walletReconciliationService.findMismatchedWallets();
      expect(mismatches).toHaveLength(1);
      expect(mismatches[0]?.isBalanced).toBe(false);
      expect(mismatches[0]?.availableDrift.toString()).toBe("0.1");
    });
  });
});

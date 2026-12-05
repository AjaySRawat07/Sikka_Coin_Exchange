import { describe, it, expect, vi, beforeEach } from "vitest";
import { AssetType, DepositStatus, LedgerEntryType, Prisma } from "@prisma/client";

const mockTx = vi.hoisted(() => ({
  $executeRaw: vi.fn(),
  $queryRaw: vi.fn(),
  deposit: { create: vi.fn() },
  wallet: { update: vi.fn() },
  ledgerEntry: { create: vi.fn() },
}));

const mockPrisma = vi.hoisted(() => ({
  $transaction: vi.fn((cb: (tx: typeof mockTx) => unknown) => cb(mockTx)),
}));

vi.mock("../../../config/prisma.js", () => ({
  default: mockPrisma,
  prisma: mockPrisma,
}));

import { depositRepository } from "../deposit.repository.js";

describe("DepositRepository.executeCompletedDeposit", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockPrisma.$transaction.mockImplementation((cb: (tx: typeof mockTx) => unknown) => cb(mockTx));
  });

  it("ensures wallet, locks row FOR UPDATE, creates deposit without assetId, updates wallet, and writes DEPOSIT ledger entry", async () => {
    const assetSummary = {
      id: "asset-eth",
      symbol: "ETH",
      name: "Ethereum",
      type: AssetType.CRYPTO,
      precision: 18,
    };

    mockTx.$executeRaw.mockResolvedValue(1);
    mockTx.$queryRaw.mockResolvedValue([
      {
        id: "w-eth",
        available: new Prisma.Decimal("1.123456789012345678"),
        locked: new Prisma.Decimal("0.25"),
      },
    ]);
    mockTx.deposit.create.mockResolvedValue({
      id: "dep-1",
      userId: "user-1",
      walletId: "w-eth",
      amount: new Prisma.Decimal("0.000000000000000001"),
      status: DepositStatus.COMPLETED,
      idempotencyKey: "key-1",
      failureReason: null,
      completedAt: new Date("2026-01-01T00:00:00Z"),
      createdAt: new Date("2026-01-01T00:00:00Z"),
      updatedAt: new Date("2026-01-01T00:00:00Z"),
      wallet: { asset: assetSummary },
    });
    mockTx.wallet.update.mockResolvedValue({
      id: "w-eth",
      userId: "user-1",
      assetId: "asset-eth",
      available: new Prisma.Decimal("1.123456789012345679"),
      locked: new Prisma.Decimal("0.25"),
      createdAt: new Date("2026-01-01T00:00:00Z"),
      updatedAt: new Date("2026-01-01T00:00:00Z"),
      asset: { ...assetSummary, isActive: true },
    });
    mockTx.ledgerEntry.create.mockResolvedValue({ id: "le-1" });

    const result = await depositRepository.executeCompletedDeposit({
      userId: "user-1",
      assetId: "asset-eth",
      assetSymbol: "ETH",
      amount: new Prisma.Decimal("0.000000000000000001"),
      idempotencyKey: "key-1",
    });

    expect(mockTx.$executeRaw).toHaveBeenCalledTimes(1);
    expect(mockTx.$queryRaw).toHaveBeenCalledTimes(1);

    const depositCreateCall = mockTx.deposit.create.mock.calls[0]?.[0];
    expect(depositCreateCall.data.assetId).toBeUndefined();
    expect(depositCreateCall.data.walletId).toBe("w-eth");

    const walletUpdateCall = mockTx.wallet.update.mock.calls[0]?.[0];
    expect(walletUpdateCall.data.available.toString()).toBe("1.123456789012345679");

    const ledgerCall = mockTx.ledgerEntry.create.mock.calls[0]?.[0];
    expect(ledgerCall.data).toMatchObject({
      walletId: "w-eth",
      entryType: LedgerEntryType.DEPOSIT,
      referenceType: "DEPOSIT",
      referenceId: "dep-1",
      idempotencyKey: "deposit:dep-1",
    });
    expect(ledgerCall.data.availableDelta.toString()).toBe("1e-18");
    expect(ledgerCall.data.availableAfter.toString()).toBe("1.123456789012345679");
    expect(ledgerCall.data.lockedDelta.toString()).toBe("0");
    expect(ledgerCall.data.lockedAfter.toString()).toBe("0.25");

    expect(result.deposit.id).toBe("dep-1");
  });
});

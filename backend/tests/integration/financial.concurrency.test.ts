import { describe, it, expect, beforeEach, afterAll } from "vitest";
import { AssetType, LedgerEntryType, Prisma, UserStatus, WithdrawalStatus } from "@prisma/client";
import prisma from "../../src/config/prisma.js";
import { resetTestDatabase } from "./helpers/db-reset.js";
import { depositService } from "../../src/modules/deposit/deposit.service.js";
import { withdrawalService } from "../../src/modules/withdrawal/withdrawal.service.js";
import { walletReconciliationService } from "../../src/modules/wallet/wallet.reconciliation.js";
import { BadRequestError, ConflictError } from "../../src/utils/errors.js";

describe("Financial Concurrency & Reconciliation (Real PostgreSQL sikka_test)", () => {
  let userId: string;

  beforeEach(async () => {
    await resetTestDatabase();

    const user = await prisma.user.create({
      data: {
        email: "trader@sikka.test",
        passwordHash: "hashed-password",
        status: UserStatus.ACTIVE,
      },
    });
    userId = user.id;

    await prisma.asset.create({
      data: {
        symbol: "INR",
        name: "Indian Rupee",
        type: AssetType.FIAT,
        precision: 2,
        minDeposit: new Prisma.Decimal("10"),
        minWithdrawal: new Prisma.Decimal("10"),
        isActive: true,
      },
    });
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  it("1. Concurrent Double-Spend Withdrawal: prevents overspend across 5 simultaneous 600 INR withdrawals on 1000 INR balance", async () => {
    const seeded = await depositService.createDeposit({
      userId,
      assetSymbol: "INR",
      amount: "1000.00",
      idempotencyKey: "seed-double-spend",
    });

    const results = await Promise.allSettled(
      Array.from({ length: 5 }, (_, idx) =>
        withdrawalService.requestWithdrawal({
          userId,
          assetSymbol: "INR",
          amount: "600.00",
          destinationAddress: "upi@alicebank",
          idempotencyKey: `double-spend-${idx}`,
        }),
      ),
    );

    const fulfilled = results.filter((r) => r.status === "fulfilled");
    const rejected = results.filter((r): r is PromiseRejectedResult => r.status === "rejected");

    expect(fulfilled).toHaveLength(1);
    expect(rejected).toHaveLength(4);
    for (const r of rejected) {
      expect(r.reason).toBeInstanceOf(BadRequestError);
    }

    const wallet = await prisma.wallet.findUniqueOrThrow({ where: { id: seeded.wallet.id } });
    expect(wallet.available.equals(new Prisma.Decimal("400"))).toBe(true);
    expect(wallet.locked.equals(new Prisma.Decimal("600"))).toBe(true);

    const report = await walletReconciliationService.reconcileWallet(seeded.wallet.id);
    expect(report.isBalanced).toBe(true);
    expect(report.availableDrift.isZero()).toBe(true);
    expect(report.lockedDrift.isZero()).toBe(true);
  });

  it("2. Idempotency Storm: handles 10 simultaneous deposits and 10 simultaneous withdrawals with identical keys cleanly", async () => {
    // 10 simultaneous deposits with identical idempotencyKey
    const depositResults = await Promise.allSettled(
      Array.from({ length: 10 }, () =>
        depositService.createDeposit({
          userId,
          assetSymbol: "INR",
          amount: "500.00",
          idempotencyKey: "storm-deposit-key",
        }),
      ),
    );

    expect(depositResults.every((r) => r.status === "fulfilled")).toBe(true);
    const deposits = depositResults.map((r) => (r as PromiseFulfilledResult<Awaited<ReturnType<typeof depositService.createDeposit>>>).value);
    const uniqueDepositIds = new Set(deposits.map((d) => d.deposit.id));
    expect(uniqueDepositIds.size).toBe(1);
    expect(deposits.filter((d) => !d.idempotentReplay)).toHaveLength(1);
    expect(deposits.filter((d) => d.idempotentReplay)).toHaveLength(9);

    const walletId = deposits[0]!.wallet.id;
    let wallet = await prisma.wallet.findUniqueOrThrow({ where: { id: walletId } });
    expect(wallet.available.equals(new Prisma.Decimal("500"))).toBe(true);
    expect(
      await prisma.ledgerEntry.count({ where: { walletId, entryType: LedgerEntryType.DEPOSIT } }),
    ).toBe(1);

    // Top up another 500 so available = 1000, then fire 10 simultaneous 600 INR withdrawals with same key
    await depositService.createDeposit({
      userId,
      assetSymbol: "INR",
      amount: "500.00",
      idempotencyKey: "storm-deposit-topup",
    });

    const withdrawalResults = await Promise.allSettled(
      Array.from({ length: 10 }, () =>
        withdrawalService.requestWithdrawal({
          userId,
          assetSymbol: "INR",
          amount: "600.00",
          destinationAddress: "upi@alicebank",
          idempotencyKey: "storm-withdrawal-key",
        }),
      ),
    );

    expect(withdrawalResults.every((r) => r.status === "fulfilled")).toBe(true);
    const withdrawals = withdrawalResults.map(
      (r) =>
        (r as PromiseFulfilledResult<Awaited<ReturnType<typeof withdrawalService.requestWithdrawal>>>)
          .value,
    );
    expect(new Set(withdrawals.map((w) => w.withdrawal.id)).size).toBe(1);
    expect(withdrawals.filter((w) => !w.idempotentReplay)).toHaveLength(1);
    expect(withdrawals.filter((w) => w.idempotentReplay)).toHaveLength(9);

    wallet = await prisma.wallet.findUniqueOrThrow({ where: { id: walletId } });
    expect(wallet.available.equals(new Prisma.Decimal("400"))).toBe(true);
    expect(wallet.locked.equals(new Prisma.Decimal("600"))).toBe(true);
    expect(
      await prisma.ledgerEntry.count({
        where: { walletId, entryType: LedgerEntryType.WITHDRAWAL_LOCK },
      }),
    ).toBe(1);

    const report = await walletReconciliationService.reconcileWallet(walletId);
    expect(report.isBalanced).toBe(true);
  });

  it("3. Mixed Contention Lost-Update Test: 20 parallel deposits, withdrawal locks, and releases preserve exact balances", async () => {
    const seeded = await depositService.createDeposit({
      userId,
      assetSymbol: "INR",
      amount: "1300.00",
      idempotencyKey: "seed-mixed-contention",
    });
    const walletId = seeded.wallet.id;

    // Lock 6 withdrawals of 50 -> starting state: available = 1000, locked = 300
    const preLocked = await Promise.all(
      Array.from({ length: 6 }, (_, i) =>
        withdrawalService.requestWithdrawal({
          userId,
          assetSymbol: "INR",
          amount: "50.00",
          destinationAddress: "upi@alicebank",
          idempotencyKey: `pre-lock-${i}`,
        }),
      ),
    );

    const operations = [
      ...Array.from({ length: 8 }, (_, i) =>
        depositService.createDeposit({
          userId,
          assetSymbol: "INR",
          amount: "100.00",
          idempotencyKey: `mixed-dep-${i}`,
        }),
      ),
      ...Array.from({ length: 6 }, (_, i) =>
        withdrawalService.requestWithdrawal({
          userId,
          assetSymbol: "INR",
          amount: "50.00",
          destinationAddress: "upi@alicebank",
          idempotencyKey: `mixed-wd-${i}`,
        }),
      ),
      ...preLocked.map((item, i) =>
        withdrawalService.failWithdrawal(item.withdrawal.id, `Bank outage ${i}`),
      ),
    ];

    expect(operations).toHaveLength(20);
    await Promise.all(operations);

    // 1000 + (8 * 100) - (6 * 50) + (6 * 50) = 1800 available; 300 + (6 * 50) - (6 * 50) = 300 locked
    const wallet = await prisma.wallet.findUniqueOrThrow({ where: { id: walletId } });
    expect(wallet.available.equals(new Prisma.Decimal("1800"))).toBe(true);
    expect(wallet.locked.equals(new Prisma.Decimal("300"))).toBe(true);

    const report = await walletReconciliationService.reconcileWallet(walletId);
    expect(report.isBalanced).toBe(true);
    expect(report.availableDrift.isZero()).toBe(true);
    expect(report.lockedDrift.isZero()).toBe(true);
  });

  it("4. Terminal State Race: concurrent completeWithdrawal and failWithdrawals settle exactly once with locked = 0", async () => {
    const seeded = await depositService.createDeposit({
      userId,
      assetSymbol: "INR",
      amount: "1000.00",
      idempotencyKey: "seed-terminal-race",
    });
    const walletId = seeded.wallet.id;

    const pending = await withdrawalService.requestWithdrawal({
      userId,
      assetSymbol: "INR",
      amount: "600.00",
      destinationAddress: "upi@alicebank",
      idempotencyKey: "terminal-race-wd",
    });

    const raceResults = await Promise.allSettled([
      withdrawalService.completeWithdrawal(pending.withdrawal.id),
      withdrawalService.failWithdrawal(pending.withdrawal.id, "Payout timeout"),
      withdrawalService.failWithdrawal(pending.withdrawal.id, "Duplicate timeout"),
    ]);

    const fulfilled = raceResults.filter((r) => r.status === "fulfilled");
    const rejected = raceResults.filter((r): r is PromiseRejectedResult => r.status === "rejected");

    expect(fulfilled).toHaveLength(1);
    expect(rejected).toHaveLength(2);
    for (const r of rejected) {
      expect(r.reason).toBeInstanceOf(ConflictError);
    }

    const wallet = await prisma.wallet.findUniqueOrThrow({ where: { id: walletId } });
    const finalWithdrawal = await prisma.withdrawal.findUniqueOrThrow({
      where: { id: pending.withdrawal.id },
    });

    expect(wallet.locked.equals(new Prisma.Decimal("0"))).toBe(true);
    if (finalWithdrawal.status === WithdrawalStatus.COMPLETED) {
      expect(wallet.available.equals(new Prisma.Decimal("400"))).toBe(true);
    } else {
      expect(finalWithdrawal.status).toBe(WithdrawalStatus.FAILED);
      expect(wallet.available.equals(new Prisma.Decimal("1000"))).toBe(true);
    }

    const terminalLedgerCount = await prisma.ledgerEntry.count({
      where: {
        referenceType: "WITHDRAWAL",
        referenceId: pending.withdrawal.id,
        entryType: { in: [LedgerEntryType.WITHDRAWAL_COMPLETE, LedgerEntryType.WITHDRAWAL_RELEASE] },
      },
    });
    expect(terminalLedgerCount).toBe(1);

    const report = await walletReconciliationService.reconcileWallet(walletId);
    expect(report.isBalanced).toBe(true);
  });

  it("5. Reconciliation Read-Skew Check: concurrent REPEATABLE READ checks see zero drift mid-flight and ledger remains append-only", async () => {
    const seeded = await depositService.createDeposit({
      userId,
      assetSymbol: "INR",
      amount: "1000.00",
      idempotencyKey: "seed-read-skew",
    });
    const walletId = seeded.wallet.id;

    const mutations = [
      ...Array.from({ length: 10 }, (_, i) =>
        depositService.createDeposit({
          userId,
          assetSymbol: "INR",
          amount: "100.00",
          idempotencyKey: `skew-dep-${i}`,
        }),
      ),
      ...Array.from({ length: 10 }, (_, i) =>
        withdrawalService.requestWithdrawal({
          userId,
          assetSymbol: "INR",
          amount: "50.00",
          destinationAddress: "upi@alicebank",
          idempotencyKey: `skew-wd-${i}`,
        }),
      ),
    ];

    const reconChecks = Array.from({ length: 15 }, () =>
      walletReconciliationService.reconcileWallet(walletId),
    );

    const [, reports] = await Promise.all([Promise.all(mutations), Promise.all(reconChecks)]);

    for (const report of reports) {
      expect(report.isBalanced).toBe(true);
      expect(report.availableDrift.isZero()).toBe(true);
      expect(report.lockedDrift.isZero()).toBe(true);
    }

    const finalReport = await walletReconciliationService.reconcileWallet(walletId);
    expect(finalReport.isBalanced).toBe(true);
    expect(finalReport.walletAvailable.equals(new Prisma.Decimal("1500"))).toBe(true);
    expect(finalReport.walletLocked.equals(new Prisma.Decimal("500"))).toBe(true);

    // Confirm PostgreSQL append-only trigger actively blocks DELETE on ledger_entries
    await expect(
      prisma.$executeRaw`DELETE FROM "ledger_entries" WHERE "wallet_id" = ${walletId}`,
    ).rejects.toThrow(/append-only/i);
  });
});

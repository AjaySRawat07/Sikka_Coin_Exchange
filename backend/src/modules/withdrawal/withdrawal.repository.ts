import crypto from "node:crypto";
import { LedgerEntryType, Prisma, WalletScope, WithdrawalStatus } from "@prisma/client";
import prisma from "../../config/prisma.js";
import { BadRequestError, ConflictError, NotFoundError } from "../../utils/errors.js";
import { walletSelect } from "../wallet/wallet.select.js";
import type { WalletRecord } from "../wallet/wallet.types.js";
import type { WithdrawalAssetConfig, WithdrawalRecord } from "./withdrawal.types.js";

const withdrawalSelect = {
  id: true,
  userId: true,
  walletId: true,
  amount: true,
  destinationAddress: true,
  status: true,
  idempotencyKey: true,
  failureReason: true,
  completedAt: true,
  failedAt: true,
  createdAt: true,
  updatedAt: true,
  wallet: {
    select: {
      asset: {
        select: {
          id: true,
          symbol: true,
          name: true,
          type: true,
          precision: true,
        },
      },
    },
  },
} satisfies Prisma.WithdrawalSelect;

export interface RequestWithdrawalParams {
  userId: string;
  assetId: string;
  assetSymbol: string;
  amount: Prisma.Decimal;
  destinationAddress: string;
  idempotencyKey: string;
}

interface SettlePendingParams {
  withdrawalId: string;
  targetStatus: typeof WithdrawalStatus.COMPLETED | typeof WithdrawalStatus.FAILED;
  failureReason?: string;
}

export class WithdrawalRepository {
  async findAssetBySymbol(symbol: string): Promise<WithdrawalAssetConfig | null> {
    return prisma.asset.findUnique({
      where: { symbol },
      select: {
        id: true,
        symbol: true,
        name: true,
        type: true,
        precision: true,
        minWithdrawal: true,
        isActive: true,
        isVirtual: true,
        canWithdraw: true,
      },
    });
  }

  async findByUserAndIdempotencyKey(
    userId: string,
    idempotencyKey: string,
  ): Promise<WithdrawalRecord | null> {
    return prisma.withdrawal.findUnique({
      where: {
        userId_idempotencyKey: {
          userId,
          idempotencyKey,
        },
      },
      select: withdrawalSelect,
    });
  }

  async findWalletByUserAndAsset(
    userId: string,
    assetId: string,
    scope: WalletScope = WalletScope.STANDARD,
  ): Promise<WalletRecord | null> {
    return prisma.wallet.findUnique({
      where: {
        userId_assetId_scope: {
          userId,
          assetId,
          scope,
        },
      },
      select: walletSelect,
    });
  }

  async findAllByUserId(userId: string): Promise<WithdrawalRecord[]> {
    return prisma.withdrawal.findMany({
      where: { userId },
      select: withdrawalSelect,
      orderBy: { createdAt: "desc" },
    });
  }

  async findByIdAndUserId(id: string, userId: string): Promise<WithdrawalRecord | null> {
    return prisma.withdrawal.findFirst({
      where: { id, userId },
      select: withdrawalSelect,
    });
  }

  async requestWithdrawal(
    params: RequestWithdrawalParams,
  ): Promise<{ withdrawal: WithdrawalRecord; wallet: WalletRecord; alreadyExisted: boolean }> {
    const { userId, assetId, assetSymbol, amount, destinationAddress, idempotencyKey } = params;

    return prisma.$transaction(async (tx) => {
      // Lock the user's STANDARD asset wallet before reading available balance so concurrent requests cannot overspend
      const lockedRows = await tx.$queryRaw<
        Array<{ id: string; available: Prisma.Decimal; locked: Prisma.Decimal }>
      >`
        SELECT "id", "available", "locked"
        FROM "wallets"
        WHERE "user_id" = ${userId}
          AND "asset_id" = ${assetId}
          AND "scope" = 'STANDARD'::"WalletScope"
        FOR UPDATE
      `;

      // Re-check idempotency after acquiring the row lock so concurrent retries see the winner's commit
      const existingInTx = await tx.withdrawal.findUnique({
        where: {
          userId_idempotencyKey: {
            userId,
            idempotencyKey,
          },
        },
        select: withdrawalSelect,
      });

      if (existingInTx) {
        const currentWallet = await tx.wallet.findUnique({
          where: { id: existingInTx.walletId },
          select: walletSelect,
        });
        if (!currentWallet) {
          throw new Error(`Wallet ${existingInTx.walletId} missing for withdrawal ${existingInTx.id}`);
        }
        return {
          withdrawal: existingInTx,
          wallet: currentWallet,
          alreadyExisted: true,
        };
      }

      const walletRow = lockedRows[0];
      if (!walletRow) {
        throw new BadRequestError(`Insufficient ${assetSymbol} available balance`);
      }

      const availableBefore = new Prisma.Decimal(walletRow.available);
      const lockedBefore = new Prisma.Decimal(walletRow.locked);

      if (availableBefore.lt(amount)) {
        throw new BadRequestError(`Insufficient ${assetSymbol} available balance`);
      }

      const availableAfter = availableBefore.minus(amount);
      const lockedAfter = lockedBefore.plus(amount);

      const withdrawal = await tx.withdrawal.create({
        data: {
          userId,
          walletId: walletRow.id,
          amount,
          destinationAddress,
          status: WithdrawalStatus.PENDING,
          idempotencyKey,
        },
        select: withdrawalSelect,
      });

      const updatedWallet = await tx.wallet.update({
        where: { id: walletRow.id },
        data: {
          available: availableAfter,
          locked: lockedAfter,
        },
        select: walletSelect,
      });

      await tx.ledgerEntry.create({
        data: {
          transactionId: crypto.randomUUID(),
          walletId: walletRow.id,
          entryType: LedgerEntryType.WITHDRAWAL_LOCK,
          availableDelta: amount.negated(),
          lockedDelta: amount,
          availableAfter,
          lockedAfter,
          referenceType: "WITHDRAWAL",
          referenceId: withdrawal.id,
          idempotencyKey: `withdrawal:${withdrawal.id}:lock`,
          description: `Locked ${amount.toFixed()} ${assetSymbol} for withdrawal`,
        },
      });

      return {
        withdrawal,
        wallet: updatedWallet,
        alreadyExisted: false,
      };
    });
  }

  async completeWithdrawal(
    withdrawalId: string,
  ): Promise<{ withdrawal: WithdrawalRecord; wallet: WalletRecord }> {
    return this.settlePendingWithdrawal({
      withdrawalId,
      targetStatus: WithdrawalStatus.COMPLETED,
    });
  }

  async failWithdrawal(
    withdrawalId: string,
    failureReason: string,
  ): Promise<{ withdrawal: WithdrawalRecord; wallet: WalletRecord }> {
    return this.settlePendingWithdrawal({
      withdrawalId,
      targetStatus: WithdrawalStatus.FAILED,
      failureReason,
    });
  }

  private async settlePendingWithdrawal(
    params: SettlePendingParams,
  ): Promise<{ withdrawal: WithdrawalRecord; wallet: WalletRecord }> {
    const { withdrawalId, targetStatus, failureReason } = params;
    const now = new Date();

    return prisma.$transaction(async (tx) => {
      // Lock withdrawal first, then wallet—same order in both transitions prevents deadlocks
      const withdrawalRows = await tx.$queryRaw<
        Array<{ id: string; wallet_id: string; amount: Prisma.Decimal; status: WithdrawalStatus }>
      >`
        SELECT "id", "wallet_id", "amount", "status"
        FROM "withdrawals"
        WHERE "id" = ${withdrawalId}
        FOR UPDATE
      `;

      const withdrawalRow = withdrawalRows[0];
      if (!withdrawalRow) {
        throw new NotFoundError("Withdrawal not found");
      }

      if (withdrawalRow.status !== WithdrawalStatus.PENDING) {
        throw new ConflictError(
          `Cannot transition withdrawal from ${withdrawalRow.status} to ${targetStatus}`,
        );
      }

      const walletRows = await tx.$queryRaw<
        Array<{ id: string; available: Prisma.Decimal; locked: Prisma.Decimal }>
      >`
        SELECT "id", "available", "locked"
        FROM "wallets"
        WHERE "id" = ${withdrawalRow.wallet_id}
        FOR UPDATE
      `;

      const walletRow = walletRows[0];
      if (!walletRow) {
        throw new Error(`Wallet ${withdrawalRow.wallet_id} missing for withdrawal ${withdrawalId}`);
      }

      const amount = new Prisma.Decimal(withdrawalRow.amount);
      const availableBefore = new Prisma.Decimal(walletRow.available);
      const lockedBefore = new Prisma.Decimal(walletRow.locked);

      if (lockedBefore.lt(amount)) {
        throw new ConflictError("Insufficient locked balance to settle withdrawal");
      }

      const isComplete = targetStatus === WithdrawalStatus.COMPLETED;
      const availableDelta = isComplete ? new Prisma.Decimal(0) : amount;
      const lockedDelta = amount.negated();
      const availableAfter = availableBefore.plus(availableDelta);
      const lockedAfter = lockedBefore.plus(lockedDelta);

      const updatedWithdrawal = await tx.withdrawal.update({
        where: { id: withdrawalId },
        data: isComplete
          ? { status: WithdrawalStatus.COMPLETED, completedAt: now }
          : { status: WithdrawalStatus.FAILED, failedAt: now, failureReason: failureReason ?? null },
        select: withdrawalSelect,
      });

      const updatedWallet = await tx.wallet.update({
        where: { id: walletRow.id },
        data: {
          available: availableAfter,
          locked: lockedAfter,
        },
        select: walletSelect,
      });

      const symbol = updatedWallet.asset.symbol;
      await tx.ledgerEntry.create({
        data: {
          transactionId: crypto.randomUUID(),
          walletId: walletRow.id,
          entryType: isComplete
            ? LedgerEntryType.WITHDRAWAL_COMPLETE
            : LedgerEntryType.WITHDRAWAL_RELEASE,
          availableDelta,
          lockedDelta,
          availableAfter,
          lockedAfter,
          referenceType: "WITHDRAWAL",
          referenceId: withdrawalId,
          idempotencyKey: `withdrawal:${withdrawalId}:${isComplete ? "complete" : "release"}`,
          description: isComplete
            ? `Completed withdrawal of ${amount.toFixed()} ${symbol}`
            : `Released ${amount.toFixed()} ${symbol} after failed withdrawal`,
        },
      });

      return {
        withdrawal: updatedWithdrawal,
        wallet: updatedWallet,
      };
    });
  }
}

export const withdrawalRepository = new WithdrawalRepository();

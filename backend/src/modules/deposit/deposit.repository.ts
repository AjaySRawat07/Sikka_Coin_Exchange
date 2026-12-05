import crypto from "node:crypto";
import { DepositStatus, LedgerEntryType, Prisma } from "@prisma/client";
import prisma from "../../config/prisma.js";
import type { WalletRecord } from "../wallet/wallet.types.js";
import type { DepositAssetConfig, DepositRecord } from "./deposit.types.js";

const depositSelect = {
  id: true,
  userId: true,
  walletId: true,
  amount: true,
  status: true,
  idempotencyKey: true,
  failureReason: true,
  completedAt: true,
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
} satisfies Prisma.DepositSelect;

const walletSelect = {
  id: true,
  userId: true,
  assetId: true,
  available: true,
  locked: true,
  createdAt: true,
  updatedAt: true,
  asset: {
    select: {
      id: true,
      symbol: true,
      name: true,
      type: true,
      precision: true,
      isActive: true,
    },
  },
} satisfies Prisma.WalletSelect;

export interface ExecuteCompletedDepositParams {
  userId: string;
  assetId: string;
  assetSymbol: string;
  amount: Prisma.Decimal;
  idempotencyKey: string;
}

export class DepositRepository {
  async findAssetBySymbol(symbol: string): Promise<DepositAssetConfig | null> {
    return prisma.asset.findUnique({
      where: { symbol },
      select: {
        id: true,
        symbol: true,
        name: true,
        type: true,
        precision: true,
        minDeposit: true,
        isActive: true,
      },
    });
  }

  async findByUserAndIdempotencyKey(
    userId: string,
    idempotencyKey: string,
  ): Promise<DepositRecord | null> {
    return prisma.deposit.findUnique({
      where: {
        userId_idempotencyKey: {
          userId,
          idempotencyKey,
        },
      },
      select: depositSelect,
    });
  }

  async findWalletByUserAndAsset(userId: string, assetId: string): Promise<WalletRecord | null> {
    return prisma.wallet.findUnique({
      where: {
        userId_assetId: {
          userId,
          assetId,
        },
      },
      select: walletSelect,
    });
  }

  async findAllByUserId(userId: string): Promise<DepositRecord[]> {
    return prisma.deposit.findMany({
      where: { userId },
      select: depositSelect,
      orderBy: { createdAt: "desc" },
    });
  }

  async findByIdAndUserId(id: string, userId: string): Promise<DepositRecord | null> {
    return prisma.deposit.findFirst({
      where: { id, userId },
      select: depositSelect,
    });
  }

  async executeCompletedDeposit(
    params: ExecuteCompletedDepositParams,
  ): Promise<{ deposit: DepositRecord; wallet: WalletRecord }> {
    const { userId, assetId, assetSymbol, amount, idempotencyKey } = params;
    const now = new Date();

    return prisma.$transaction(async (tx) => {
      // Ensure the user's wallet row exists without failing on concurrent first-time deposits
      await tx.$executeRaw`
        INSERT INTO "wallets" ("id", "user_id", "asset_id", "available", "locked", "created_at", "updated_at")
        VALUES (${crypto.randomUUID()}, ${userId}, ${assetId}, 0, 0, ${now}, ${now})
        ON CONFLICT ("user_id", "asset_id") DO NOTHING
      `;

      // Lock only this user's asset wallet row so concurrent balance updates serialize safely
      const lockedRows = await tx.$queryRaw<
        Array<{ id: string; available: Prisma.Decimal; locked: Prisma.Decimal }>
      >`
        SELECT "id", "available", "locked"
        FROM "wallets"
        WHERE "user_id" = ${userId} AND "asset_id" = ${assetId}
        FOR UPDATE
      `;

      const walletRow = lockedRows[0];
      if (!walletRow) {
        throw new Error(`Wallet row missing after upsert for user ${userId} and asset ${assetId}`);
      }

      const availableBefore = new Prisma.Decimal(walletRow.available);
      const lockedBefore = new Prisma.Decimal(walletRow.locked);
      const availableAfter = availableBefore.plus(amount);

      const deposit = await tx.deposit.create({
        data: {
          userId,
          walletId: walletRow.id,
          amount,
          status: DepositStatus.COMPLETED,
          idempotencyKey,
          completedAt: now,
        },
        select: depositSelect,
      });

      const updatedWallet = await tx.wallet.update({
        where: { id: walletRow.id },
        data: { available: availableAfter },
        select: walletSelect,
      });

      await tx.ledgerEntry.create({
        data: {
          transactionId: crypto.randomUUID(),
          walletId: walletRow.id,
          entryType: LedgerEntryType.DEPOSIT,
          availableDelta: amount,
          lockedDelta: new Prisma.Decimal(0),
          availableAfter,
          lockedAfter: lockedBefore,
          referenceType: "DEPOSIT",
          referenceId: deposit.id,
          idempotencyKey: `deposit:${deposit.id}`,
          description: `Simulated deposit of ${amount.toFixed()} ${assetSymbol}`,
        },
      });

      return {
        deposit,
        wallet: updatedWallet,
      };
    });
  }
}

export const depositRepository = new DepositRepository();

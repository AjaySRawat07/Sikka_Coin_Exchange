import { Prisma } from "@prisma/client";
import prisma from "../../config/prisma.js";
import { NotFoundError } from "../../utils/errors.js";

interface RawReconciliationRow {
  walletId: string;
  userId: string;
  assetSymbol: string;
  walletAvailable: Prisma.Decimal | string | number;
  walletLocked: Prisma.Decimal | string | number;
  ledgerAvailableSum: Prisma.Decimal | string | number;
  ledgerLockedSum: Prisma.Decimal | string | number;
}

export interface WalletReconciliationReport {
  walletId: string;
  userId: string;
  assetSymbol: string;
  walletAvailable: Prisma.Decimal;
  walletLocked: Prisma.Decimal;
  ledgerAvailableSum: Prisma.Decimal;
  ledgerLockedSum: Prisma.Decimal;
  availableDrift: Prisma.Decimal;
  lockedDrift: Prisma.Decimal;
  isBalanced: boolean;
}

function toReconciliationReport(row: RawReconciliationRow): WalletReconciliationReport {
  const walletAvailable = new Prisma.Decimal(row.walletAvailable);
  const walletLocked = new Prisma.Decimal(row.walletLocked);
  const ledgerAvailableSum = new Prisma.Decimal(row.ledgerAvailableSum);
  const ledgerLockedSum = new Prisma.Decimal(row.ledgerLockedSum);

  const availableDrift = walletAvailable.minus(ledgerAvailableSum);
  const lockedDrift = walletLocked.minus(ledgerLockedSum);

  return {
    walletId: row.walletId,
    userId: row.userId,
    assetSymbol: row.assetSymbol,
    walletAvailable,
    walletLocked,
    ledgerAvailableSum,
    ledgerLockedSum,
    availableDrift,
    lockedDrift,
    isBalanced: availableDrift.isZero() && lockedDrift.isZero(),
  };
}

export class WalletReconciliationService {
  // Single REPEATABLE READ snapshot prevents false-positive read-skew while concurrent trades/deposits commit.
  async reconcileWallet(walletId: string): Promise<WalletReconciliationReport> {
    const rows = await prisma.$transaction(
      (tx) =>
        tx.$queryRaw<RawReconciliationRow[]>`
          SELECT
            w."id" AS "walletId",
            w."user_id" AS "userId",
            a."symbol" AS "assetSymbol",
            w."available" AS "walletAvailable",
            w."locked" AS "walletLocked",
            COALESCE(SUM(le."available_delta"), 0) AS "ledgerAvailableSum",
            COALESCE(SUM(le."locked_delta"), 0) AS "ledgerLockedSum"
          FROM "wallets" w
          INNER JOIN "assets" a ON a."id" = w."asset_id"
          LEFT JOIN "ledger_entries" le ON le."wallet_id" = w."id"
          WHERE w."id" = ${walletId}
          GROUP BY w."id", a."symbol"
        `,
      { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead },
    );

    const row = rows[0];
    if (!row) {
      throw new NotFoundError(`Wallet '${walletId}' was not found`);
    }

    return toReconciliationReport(row);
  }

  async findMismatchedWallets(): Promise<WalletReconciliationReport[]> {
    const rows = await prisma.$transaction(
      (tx) =>
        tx.$queryRaw<RawReconciliationRow[]>`
          SELECT
            w."id" AS "walletId",
            w."user_id" AS "userId",
            a."symbol" AS "assetSymbol",
            w."available" AS "walletAvailable",
            w."locked" AS "walletLocked",
            COALESCE(SUM(le."available_delta"), 0) AS "ledgerAvailableSum",
            COALESCE(SUM(le."locked_delta"), 0) AS "ledgerLockedSum"
          FROM "wallets" w
          INNER JOIN "assets" a ON a."id" = w."asset_id"
          LEFT JOIN "ledger_entries" le ON le."wallet_id" = w."id"
          GROUP BY w."id", a."symbol"
          HAVING
            w."available" <> COALESCE(SUM(le."available_delta"), 0)
            OR w."locked" <> COALESCE(SUM(le."locked_delta"), 0)
        `,
      { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead },
    );

    return rows.map(toReconciliationReport);
  }
}

export const walletReconciliationService = new WalletReconciliationService();

import crypto from "node:crypto";
import { LedgerEntryType, Prisma } from "@prisma/client";
import prisma from "../../config/prisma.js";

export const WELCOME_BONUS_ASSET_SYMBOL = "VUSD";
export const WELCOME_BONUS_AMOUNT = new Prisma.Decimal("100000");
export const WELCOME_BONUS_REASON = "WELCOME_BONUS";

export interface DemoGrantSummary {
  id: string;
  userId: string;
  walletId: string;
  assetSymbol: string;
  amount: string;
  reason: string;
  createdAt: Date;
}

export class DemoGrantService {
  /**
   * Atomically grants the one-time $100,000 Virtual USD (VUSD) demo bonus inside
   * an existing transaction using INSERT ... ON CONFLICT DO NOTHING RETURNING.
   * Never double-credits and never aborts the caller transaction on concurrent calls.
   */
  async grantWelcomeBonusInTx(
    tx: Prisma.TransactionClient,
    userId: string,
    now: Date = new Date(),
  ): Promise<{ granted: boolean; grantId: string | null }> {
    // 1. Ensure virtual USD asset exists with non-withdrawable, non-depositable flags
    await tx.$executeRaw`
      INSERT INTO "assets" (
        "id", "symbol", "name", "type", "precision", "min_deposit", "min_withdrawal",
        "is_active", "is_virtual", "can_deposit", "can_withdraw", "logo_symbol", "created_at", "updated_at"
      )
      VALUES (
        ${crypto.randomUUID()},
        ${WELCOME_BONUS_ASSET_SYMBOL},
        'Virtual USD (Demo)',
        'FIAT'::"AssetType",
        2,
        0,
        0,
        true,
        true,
        false,
        false,
        'USD',
        ${now},
        ${now}
      )
      ON CONFLICT ("symbol") DO NOTHING
    `;

    const vusdAsset = await tx.asset.findUniqueOrThrow({
      where: { symbol: WELCOME_BONUS_ASSET_SYMBOL },
      select: { id: true, symbol: true, precision: true },
    });

    // 2. Ensure dedicated DEMO-scoped VUSD wallet exists and lock it FOR UPDATE
    await tx.$executeRaw`
      INSERT INTO "wallets" ("id", "user_id", "asset_id", "scope", "available", "locked", "created_at", "updated_at")
      VALUES (${crypto.randomUUID()}, ${userId}, ${vusdAsset.id}, 'DEMO'::"WalletScope", 0, 0, ${now}, ${now})
      ON CONFLICT ("user_id", "asset_id", "scope") DO NOTHING
    `;

    const walletRows = await tx.$queryRaw<
      Array<{ id: string; available: Prisma.Decimal; locked: Prisma.Decimal }>
    >`
      SELECT "id", "available", "locked"
      FROM "wallets"
      WHERE "user_id" = ${userId}
        AND "asset_id" = ${vusdAsset.id}
        AND "scope" = 'DEMO'::"WalletScope"
      FOR UPDATE
    `;

    const walletRow = walletRows[0];
    if (!walletRow) {
      throw new Error(`DEMO VUSD wallet missing for user ${userId}`);
    }

    // 3. Atomic single-grant insertion guard on unique user_id + idempotency_key
    const grantId = crypto.randomUUID();
    const idempotencyKey = `demo-grant:${userId}:welcome-bonus`;

    const insertedGrants = await tx.$queryRaw<Array<{ id: string }>>`
      INSERT INTO "demo_grants" ("id", "user_id", "wallet_id", "asset_id", "amount", "reason", "idempotency_key", "created_at")
      VALUES (
        ${grantId},
        ${userId},
        ${walletRow.id},
        ${vusdAsset.id},
        ${WELCOME_BONUS_AMOUNT},
        ${WELCOME_BONUS_REASON},
        ${idempotencyKey},
        ${now}
      )
      ON CONFLICT DO NOTHING
      RETURNING "id"
    `;

    const claimed = insertedGrants[0];
    if (!claimed) {
      return { granted: false, grantId: null };
    }

    const availableBefore = new Prisma.Decimal(walletRow.available);
    const lockedAfter = new Prisma.Decimal(walletRow.locked);
    const availableAfter = availableBefore.plus(WELCOME_BONUS_AMOUNT);

    await tx.wallet.update({
      where: { id: walletRow.id },
      data: { available: availableAfter },
    });

    await tx.ledgerEntry.create({
      data: {
        transactionId: crypto.randomUUID(),
        walletId: walletRow.id,
        entryType: LedgerEntryType.WELCOME_BONUS,
        availableDelta: WELCOME_BONUS_AMOUNT,
        lockedDelta: new Prisma.Decimal(0),
        availableAfter,
        lockedAfter,
        referenceType: "DEMO_GRANT",
        referenceId: claimed.id,
        idempotencyKey: `${idempotencyKey}:ledger`,
        description: `Credited ${WELCOME_BONUS_AMOUNT.toFixed(vusdAsset.precision)} ${vusdAsset.symbol} virtual demo joining bonus`,
      },
    });

    return { granted: true, grantId: claimed.id };
  }

  async grantWelcomeBonus(userId: string): Promise<{ granted: boolean; grantId: string | null }> {
    const now = new Date();
    return prisma.$transaction((tx) => this.grantWelcomeBonusInTx(tx, userId, now));
  }

  async getUserDemoGrant(userId: string): Promise<DemoGrantSummary | null> {
    const grant = await prisma.demoGrant.findUnique({
      where: { userId },
      select: {
        id: true,
        userId: true,
        walletId: true,
        amount: true,
        reason: true,
        createdAt: true,
        asset: { select: { symbol: true, precision: true } },
      },
    });

    if (!grant) {
      return null;
    }

    return {
      id: grant.id,
      userId: grant.userId,
      walletId: grant.walletId,
      assetSymbol: grant.asset.symbol,
      amount: grant.amount.toFixed(grant.asset.precision),
      reason: grant.reason,
      createdAt: grant.createdAt,
    };
  }
}

export const demoGrantService = new DemoGrantService();

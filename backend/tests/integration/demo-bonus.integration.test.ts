import crypto from "node:crypto";
import { describe, it, expect, beforeEach, afterAll, vi } from "vitest";
import {
  AssetType,
  EmailDeliveryStatus,
  LedgerEntryType,
  MarketStatus,
  OrderSide,
  OrderStatus,
  Prisma,
  UserStatus,
  WalletScope,
} from "@prisma/client";
import prisma from "../../src/config/prisma.js";
import { resetTestDatabase } from "./helpers/db-reset.js";
import { hashRefreshToken } from "../../src/common/utils/token.js";
import { emailService } from "../../src/common/services/email.service.js";
import { authService } from "../../src/modules/auth/auth.service.js";
import { demoGrantService } from "../../src/modules/wallet/demo-grant.service.js";
import { depositService } from "../../src/modules/deposit/deposit.service.js";
import { withdrawalService } from "../../src/modules/withdrawal/withdrawal.service.js";
import { orderService } from "../../src/modules/order/order.service.js";
import { bookRegistry } from "../../src/modules/matching/book-registry.js";
import { walletReconciliationService } from "../../src/modules/wallet/wallet.reconciliation.js";
import { BadRequestError, ForbiddenError } from "../../src/utils/errors.js";

describe("$100,000 Demo Joining Bonus & Scope Isolation (Real PostgreSQL sikka_test)", () => {
  beforeEach(async () => {
    await resetTestDatabase();
    vi.restoreAllMocks();
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  it("credits exactly 100,000 VUSD atomically on email verification and blocks concurrent duplicate grants", async () => {
    vi.spyOn(emailService, "sendVerificationEmail").mockResolvedValue({
      delivered: true,
      status: EmailDeliveryStatus.ACCEPTED,
      logId: "log-demo-1",
      providerMessageId: "mock-demo-1",
    });

    const user = await authService.register({
      email: "demo-newbie@sikka.test",
      password: "StrongPassword123!",
      username: "demonub",
    });

    expect(await prisma.demoGrant.count({ where: { userId: user.id } })).toBe(0);

    const rawToken = "demo-verify-token-0123456789abcdef";
    await prisma.emailVerificationToken.create({
      data: {
        userId: user.id,
        tokenHash: hashRefreshToken(rawToken),
        expiresAt: new Date(Date.now() + 60 * 60 * 1000),
      },
    });

    const verified = await authService.verifyEmail(rawToken);
    expect(verified.status).toBe(UserStatus.ACTIVE);

    // Concurrent duplicate retries must still produce exactly 1 grant and $100,000 VUSD
    const concurrentResults = await Promise.all(
      Array.from({ length: 10 }, () => demoGrantService.grantWelcomeBonus(user.id)),
    );
    expect(concurrentResults.every((r) => !r.granted)).toBe(true);

    const grants = await prisma.demoGrant.findMany({ where: { userId: user.id } });
    expect(grants).toHaveLength(1);
    expect(grants[0]!.amount.equals(new Prisma.Decimal("100000"))).toBe(true);

    const vusdAsset = await prisma.asset.findUniqueOrThrow({ where: { symbol: "VUSD" } });
    expect(vusdAsset.isVirtual).toBe(true);
    expect(vusdAsset.canDeposit).toBe(false);
    expect(vusdAsset.canWithdraw).toBe(false);

    const demoWallet = await prisma.wallet.findUniqueOrThrow({
      where: {
        userId_assetId_scope: {
          userId: user.id,
          assetId: vusdAsset.id,
          scope: WalletScope.DEMO,
        },
      },
    });
    expect(demoWallet.available.equals(new Prisma.Decimal("100000"))).toBe(true);
    expect(demoWallet.locked.isZero()).toBe(true);

    const ledgerEntries = await prisma.ledgerEntry.findMany({
      where: { walletId: demoWallet.id, entryType: LedgerEntryType.WELCOME_BONUS },
    });
    expect(ledgerEntries).toHaveLength(1);

    const recon = await walletReconciliationService.reconcileWallet(demoWallet.id);
    expect(recon.isBalanced).toBe(true);
    expect(await walletReconciliationService.findMismatchedWallets()).toEqual([]);
  });

  it("blocks deposits/withdrawals of VUSD and keeps DEMO trades strictly isolated from STANDARD wallets", async () => {
    const alice = await prisma.user.create({
      data: {
        email: "demo-alice@sikka.test",
        passwordHash: "hash",
        username: "demoalice",
        status: UserStatus.ACTIVE,
      },
    });
    const bob = await prisma.user.create({
      data: {
        email: "demo-bob@sikka.test",
        passwordHash: "hash",
        username: "demobob",
        status: UserStatus.ACTIVE,
      },
    });

    await demoGrantService.grantWelcomeBonus(alice.id);

    await expect(
      depositService.createDeposit({
        userId: alice.id,
        assetSymbol: "VUSD",
        amount: "500",
        idempotencyKey: "dep-vusd-1",
      }),
    ).rejects.toThrow(BadRequestError);

    await expect(
      withdrawalService.requestWithdrawal({
        userId: alice.id,
        assetSymbol: "VUSD",
        amount: "500",
        destinationAddress: "bank-acct-001",
        idempotencyKey: "wd-vusd-1",
      }),
    ).rejects.toThrow(ForbiddenError);

    const vusdAsset = await prisma.asset.findUniqueOrThrow({ where: { symbol: "VUSD" } });
    const btcAsset = await prisma.asset.create({
      data: {
        symbol: "BTC",
        name: "Bitcoin",
        type: AssetType.CRYPTO,
        precision: 8,
        minDeposit: new Prisma.Decimal("0.0001"),
        minWithdrawal: new Prisma.Decimal("0.0005"),
        isActive: true,
      },
    });

    // Give Bob BTC exclusively inside DEMO scope
    const bobDemoBtcWallet = await prisma.wallet.create({
      data: {
        userId: bob.id,
        assetId: btcAsset.id,
        scope: WalletScope.DEMO,
        available: new Prisma.Decimal("1.0"),
        locked: new Prisma.Decimal("0"),
      },
    });
    await prisma.ledgerEntry.create({
      data: {
        transactionId: crypto.randomUUID(),
        walletId: bobDemoBtcWallet.id,
        entryType: LedgerEntryType.WELCOME_BONUS,
        availableDelta: new Prisma.Decimal("1.0"),
        lockedDelta: new Prisma.Decimal("0"),
        availableAfter: new Prisma.Decimal("1.0"),
        lockedAfter: new Prisma.Decimal("0"),
        referenceType: "DEMO_GRANT",
        referenceId: crypto.randomUUID(),
        idempotencyKey: `test-demo-btc-${bob.id}`,
        description: "Test demo BTC liquidity",
      },
    });

    const btcVusdMarket = await prisma.market.create({
      data: {
        symbol: "BTC_VUSD",
        scope: WalletScope.DEMO,
        baseAssetId: btcAsset.id,
        quoteAssetId: vusdAsset.id,
        status: MarketStatus.TRADING,
        tickSize: new Prisma.Decimal("0.01"),
        stepSize: new Prisma.Decimal("0.0001"),
        minQty: new Prisma.Decimal("0.0001"),
        minNotional: new Prisma.Decimal("10"),
        makerFeeRate: new Prisma.Decimal("0.001"),
        takerFeeRate: new Prisma.Decimal("0.001"),
      },
    });
    bookRegistry.getOrCreateBook(btcVusdMarket.id);

    const sell = await orderService.placeLimitOrder({
      userId: bob.id,
      marketSymbol: "BTC_VUSD",
      side: OrderSide.SELL,
      price: "60000.00",
      quantity: "0.5",
      idempotencyKey: "demo-sell-1",
    });
    expect(sell.order.status).toBe(OrderStatus.OPEN);

    const buy = await orderService.placeLimitOrder({
      userId: alice.id,
      marketSymbol: "BTC_VUSD",
      side: OrderSide.BUY,
      price: "60000.00",
      quantity: "0.5",
      idempotencyKey: "demo-buy-1",
    });
    expect(buy.order.status).toBe(OrderStatus.FILLED);

    // Alice received 0.5 BTC inside DEMO scope, NOT in STANDARD scope
    const aliceDemoBtc = await prisma.wallet.findUniqueOrThrow({
      where: {
        userId_assetId_scope: { userId: alice.id, assetId: btcAsset.id, scope: WalletScope.DEMO },
      },
    });
    expect(aliceDemoBtc.available.equals(new Prisma.Decimal("0.5"))).toBe(true);

    const aliceStdBtc = await prisma.wallet.findUnique({
      where: {
        userId_assetId_scope: {
          userId: alice.id,
          assetId: btcAsset.id,
          scope: WalletScope.STANDARD,
        },
      },
    });
    expect(aliceStdBtc).toBeNull();

    // Attempting to withdraw simulated BTC fails because DEMO funds do not exist in STANDARD wallet
    await expect(
      withdrawalService.requestWithdrawal({
        userId: alice.id,
        assetSymbol: "BTC",
        amount: "0.1",
        destinationAddress: "bc1qdemotestaddress",
        idempotencyKey: "wd-demo-btc-attempt",
      }),
    ).rejects.toThrow(BadRequestError);

    expect(await walletReconciliationService.findMismatchedWallets()).toEqual([]);
  });
});

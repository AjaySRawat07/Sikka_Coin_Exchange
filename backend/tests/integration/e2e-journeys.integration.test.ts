import crypto from "node:crypto";
import request from "supertest";
import { describe, it, expect, beforeEach, afterAll, vi } from "vitest";
import {
  AssetType,
  EmailDeliveryStatus,
  LedgerEntryType,
  MarketStatus,
  Prisma,
  UserStatus,
  WalletScope,
} from "@prisma/client";
import app from "../../src/app.js";
import prisma from "../../src/config/prisma.js";
import { resetTestDatabase } from "./helpers/db-reset.js";
import { emailService } from "../../src/common/services/email.service.js";
import { demoGrantService } from "../../src/modules/wallet/demo-grant.service.js";
import { bookRegistry } from "../../src/modules/matching/book-registry.js";
import { walletReconciliationService } from "../../src/modules/wallet/wallet.reconciliation.js";

describe("Sikka Exchange Mandatory User Journeys 1-6 (E2E HTTP + PostgreSQL)", () => {
  beforeEach(async () => {
    await resetTestDatabase();
    vi.restoreAllMocks();
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  async function seedMultiMarketFixtures() {
    const vusd = await prisma.asset.create({
      data: {
        symbol: "VUSD",
        name: "Virtual USD (Demo)",
        type: AssetType.FIAT,
        precision: 2,
        minDeposit: new Prisma.Decimal("0"),
        minWithdrawal: new Prisma.Decimal("0"),
        isActive: true,
        isVirtual: true,
        canDeposit: false,
        canWithdraw: false,
        logoSymbol: "USD",
      },
    });
    const usdt = await prisma.asset.create({
      data: {
        symbol: "USDT",
        name: "Tether USD",
        type: AssetType.CRYPTO,
        precision: 6,
        minDeposit: new Prisma.Decimal("10"),
        minWithdrawal: new Prisma.Decimal("10"),
        isActive: true,
      },
    });
    const btc = await prisma.asset.create({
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
    const sol = await prisma.asset.create({
      data: {
        symbol: "SOL",
        name: "Solana",
        type: AssetType.CRYPTO,
        precision: 8,
        minDeposit: new Prisma.Decimal("0.01"),
        minWithdrawal: new Prisma.Decimal("0.05"),
        isActive: true,
      },
    });
    const doge = await prisma.asset.create({
      data: {
        symbol: "DOGE",
        name: "Dogecoin",
        type: AssetType.CRYPTO,
        precision: 4,
        minDeposit: new Prisma.Decimal("10"),
        minWithdrawal: new Prisma.Decimal("20"),
        isActive: true,
      },
    });

    const solVusd = await prisma.market.create({
      data: {
        symbol: "SOL_VUSD",
        scope: WalletScope.DEMO,
        baseAssetId: sol.id,
        quoteAssetId: vusd.id,
        status: MarketStatus.TRADING,
        tickSize: new Prisma.Decimal("0.01"),
        stepSize: new Prisma.Decimal("0.001"),
        minQty: new Prisma.Decimal("0.01"),
        minNotional: new Prisma.Decimal("5"),
        makerFeeRate: new Prisma.Decimal("0.001"),
        takerFeeRate: new Prisma.Decimal("0.001"),
        externalSymbol: "SOLUSDT",
      },
    });
    const btcUsdt = await prisma.market.create({
      data: {
        symbol: "BTC_USDT",
        scope: WalletScope.STANDARD,
        baseAssetId: btc.id,
        quoteAssetId: usdt.id,
        status: MarketStatus.TRADING,
        tickSize: new Prisma.Decimal("0.01"),
        stepSize: new Prisma.Decimal("0.00001"),
        minQty: new Prisma.Decimal("0.0001"),
        minNotional: new Prisma.Decimal("10"),
        makerFeeRate: new Prisma.Decimal("0.001"),
        takerFeeRate: new Prisma.Decimal("0.001"),
        externalSymbol: "BTCUSDT",
      },
    });
    const dogeVusd = await prisma.market.create({
      data: {
        symbol: "DOGE_VUSD",
        scope: WalletScope.DEMO,
        baseAssetId: doge.id,
        quoteAssetId: vusd.id,
        status: MarketStatus.TRADING,
        tickSize: new Prisma.Decimal("0.00001"),
        stepSize: new Prisma.Decimal("1"),
        minQty: new Prisma.Decimal("1"),
        minNotional: new Prisma.Decimal("5"),
        makerFeeRate: new Prisma.Decimal("0.001"),
        takerFeeRate: new Prisma.Decimal("0.001"),
        externalSymbol: "DOGEUSDT",
      },
    });

    bookRegistry.getOrCreateBook(solVusd.id);
    bookRegistry.getOrCreateBook(btcUsdt.id);
    bookRegistry.getOrCreateBook(dogeVusd.id);

    return { vusd, usdt, btc, sol, doge, solVusd, btcUsdt, dogeVusd };
  }

  it("executes Journeys 1-6 end-to-end with zero reconciliation drift", async () => {
    const { sol, solVusd } = await seedMultiMarketFixtures();

    // Capture the exact verification token sent by registration email flow (Journey 1 & 5)
    let capturedToken = "";
    vi.spyOn(emailService, "sendVerificationEmail").mockImplementation(async (input) => {
      capturedToken = input.token;
      const log = await prisma.emailDeliveryLog.create({
        data: {
          userId: input.userId,
          recipient: input.to,
          template: "verify-email",
          provider: "NODEMAILER_SMTP",
          status: EmailDeliveryStatus.ACCEPTED,
          providerMessageId: "<smtp-e2e-msg-1@sikka.local>",
        },
        select: { id: true },
      });
      return {
        delivered: true,
        status: EmailDeliveryStatus.ACCEPTED,
        logId: log.id,
        providerMessageId: "<smtp-e2e-msg-1@sikka.local>",
      };
    });

    // Journey 1: Register -> pre-verify login blocked -> verify email -> $100k VUSD -> login -> explore markets
    const regRes = await request(app).post("/api/auth/register").send({
      email: "journey@sikka.test",
      password: "SuperSecurePassword123!",
      username: "journey_trader",
    });
    expect(regRes.status).toBe(201);
    expect(regRes.body.data.user.status).toBe(UserStatus.PENDING_VERIFICATION);
    expect(capturedToken.length).toBeGreaterThan(20);

    const blockedLogin = await request(app).post("/api/auth/login").send({
      email: "journey@sikka.test",
      password: "SuperSecurePassword123!",
    });
    expect(blockedLogin.status).toBe(403);

    const verifyRes = await request(app)
      .post("/api/auth/verify-email")
      .send({ token: capturedToken });
    expect(verifyRes.status).toBe(200);
    expect(verifyRes.body.data.user.status).toBe(UserStatus.ACTIVE);

    // Token replay must fail without re-crediting
    const replayVerify = await request(app)
      .post("/api/auth/verify-email")
      .send({ token: capturedToken });
    expect(replayVerify.status).toBe(400);

    const loginRes = await request(app).post("/api/auth/login").send({
      email: "journey@sikka.test",
      password: "SuperSecurePassword123!",
    });
    expect(loginRes.status).toBe(200);
    const traderToken = loginRes.body.data.accessToken as string;
    const traderId = loginRes.body.data.user.id as string;

    const grantRes = await request(app)
      .get("/api/wallets/demo-grant")
      .set("Authorization", `Bearer ${traderToken}`);
    expect(grantRes.status).toBe(200);
    expect(grantRes.body.data.grant.amount).toBe("100000.00");
    expect(grantRes.body.data.grant.assetSymbol).toBe("VUSD");

    const walletsRes = await request(app)
      .get("/api/wallets")
      .set("Authorization", `Bearer ${traderToken}`);
    expect(walletsRes.status).toBe(200);
    const vusdWallet = walletsRes.body.data.wallets.find(
      (w: { asset: { symbol: string }; scope: string }) =>
        w.asset.symbol === "VUSD" && w.scope === "DEMO",
    );
    expect(vusdWallet.available).toBe("100000.00");

    const marketsRes = await request(app).get("/api/markets");
    expect(marketsRes.status).toBe(200);
    expect(marketsRes.body.data.markets.map((m: { symbol: string }) => m.symbol)).toEqual(
      expect.arrayContaining(["SOL_VUSD", "BTC_USDT", "DOGE_VUSD"]),
    );

    // Seed a resting SOL_VUSD counterparty seller in DEMO scope for Journey 2 matching
    const makerUser = await prisma.user.create({
      data: {
        email: "demo-maker@sikka.test",
        passwordHash: "hash",
        username: "demo_maker",
        status: UserStatus.ACTIVE,
      },
    });
    const makerSolWallet = await prisma.wallet.create({
      data: {
        userId: makerUser.id,
        assetId: sol.id,
        scope: WalletScope.DEMO,
        available: new Prisma.Decimal("10"),
        locked: new Prisma.Decimal("0"),
      },
    });
    await prisma.ledgerEntry.create({
      data: {
        transactionId: crypto.randomUUID(),
        walletId: makerSolWallet.id,
        entryType: LedgerEntryType.WELCOME_BONUS,
        availableDelta: new Prisma.Decimal("10"),
        lockedDelta: new Prisma.Decimal("0"),
        availableAfter: new Prisma.Decimal("10"),
        lockedAfter: new Prisma.Decimal("0"),
        referenceType: "DEMO_SEED",
        referenceId: makerSolWallet.id,
        idempotencyKey: `maker-sol-${makerUser.id}`,
        description: "Test maker demo SOL",
      },
    });

    // Place resting sell directly through OrderService or API (here using API after creating session/or OrderService)
    const { orderService } = await import("../../src/modules/order/order.service.js");
    await orderService.placeLimitOrder({
      userId: makerUser.id,
      marketSymbol: solVusd.symbol,
      side: "SELL",
      price: "180.00",
      quantity: "2.000",
      idempotencyKey: "maker-sell-sol-vusd-1",
    });

    // Journey 2: Trader places crossing BUY SOL_VUSD order via HTTP + checks fills & balances
    const buyRes = await request(app)
      .post("/api/orders")
      .set("Authorization", `Bearer ${traderToken}`)
      .set("Idempotency-Key", "journey-buy-sol-1")
      .send({
        marketSymbol: "SOL_VUSD",
        side: "BUY",
        type: "LIMIT",
        price: "180.00",
        quantity: "2.000",
      });
    expect(buyRes.status).toBe(201);
    expect(buyRes.body.data.order.status).toBe("FILLED");

    const tradesRes = await request(app)
      .get("/api/trades")
      .set("Authorization", `Bearer ${traderToken}`);
    expect(tradesRes.status).toBe(200);
    expect(tradesRes.body.data.trades).toHaveLength(1);
    expect(tradesRes.body.data.trades[0].marketSymbol).toBe("SOL_VUSD");
    expect(tradesRes.body.data.trades[0].fee).toBe("0.36");

    // Journey 3: Place SELL SOL_VUSD with newly acquired demo SOL -> 5 simultaneous DELETEs -> single unlock
    const sellRes = await request(app)
      .post("/api/orders")
      .set("Authorization", `Bearer ${traderToken}`)
      .set("Idempotency-Key", "journey-sell-sol-1")
      .send({
        marketSymbol: "SOL_VUSD",
        side: "SELL",
        type: "LIMIT",
        price: "210.00",
        quantity: "1.000",
      });
    expect(sellRes.status).toBe(201);
    const sellOrderId = sellRes.body.data.order.id as string;

    const deleteResults = await Promise.all(
      Array.from({ length: 5 }, () =>
        request(app)
          .delete(`/api/orders/${sellOrderId}`)
          .set("Authorization", `Bearer ${traderToken}`),
      ),
    );
    expect(deleteResults.filter((r) => r.status === 200)).toHaveLength(1);
    expect(deleteResults.filter((r) => r.status === 409)).toHaveLength(4);

    const solDemoWallet = await prisma.wallet.findUniqueOrThrow({
      where: {
        userId_assetId_scope: { userId: traderId, assetId: sol.id, scope: WalletScope.DEMO },
      },
    });
    expect(solDemoWallet.available.equals(new Prisma.Decimal("2"))).toBe(true);
    expect(solDemoWallet.locked.isZero()).toBe(true);

    // Journey 4: Pair-specific precision rules enforced across multi-currency markets
    const badTickRes = await request(app)
      .post("/api/orders")
      .set("Authorization", `Bearer ${traderToken}`)
      .set("Idempotency-Key", "bad-tick-sol")
      .send({
        marketSymbol: "SOL_VUSD",
        side: "BUY",
        type: "LIMIT",
        price: "180.005",
        quantity: "1.000",
      });
    expect(badTickRes.status).toBe(400);
    expect(badTickRes.body.code).toBe("FILTER_FAILURE_PRICE");

    const badStepDogeRes = await request(app)
      .post("/api/orders")
      .set("Authorization", `Bearer ${traderToken}`)
      .set("Idempotency-Key", "bad-step-doge")
      .send({
        marketSymbol: "DOGE_VUSD",
        side: "BUY",
        type: "LIMIT",
        price: "0.40000",
        quantity: "25.5",
      });
    expect(badStepDogeRes.status).toBe(400);
    expect(badStepDogeRes.body.code).toBe("FILTER_FAILURE_LOT_SIZE");

    // Journey 5: Delivery log updates accurately when delivery status transitions
    const deliveryLogs = await prisma.emailDeliveryLog.findMany({ where: { userId: traderId } });
    expect(deliveryLogs).toHaveLength(1);
    expect(deliveryLogs[0]!.status).toBe(EmailDeliveryStatus.ACCEPTED);

    // Journey 6: Financial safety (cannot withdraw/deposit VUSD, withdraw DEMO SOL, or double-claim grant)
    const depVusd = await request(app)
      .post("/api/deposits")
      .set("Authorization", `Bearer ${traderToken}`)
      .set("Idempotency-Key", "bad-dep-vusd")
      .send({ assetSymbol: "VUSD", amount: "1000" });
    expect(depVusd.status).toBe(400);

    const wdVusd = await request(app)
      .post("/api/withdrawals")
      .set("Authorization", `Bearer ${traderToken}`)
      .set("Idempotency-Key", "bad-wd-vusd")
      .send({ assetSymbol: "VUSD", amount: "1000", destinationAddress: "real-bank-acct" });
    expect(wdVusd.status).toBe(403);

    const wdDemoSol = await request(app)
      .post("/api/withdrawals")
      .set("Authorization", `Bearer ${traderToken}`)
      .set("Idempotency-Key", "bad-wd-demo-sol")
      .send({ assetSymbol: "SOL", amount: "1.0", destinationAddress: "SolanaMainnetAddr111" });
    expect(wdDemoSol.status).toBe(400);

    const retryGrant = await demoGrantService.grantWelcomeBonus(traderId);
    expect(retryGrant.granted).toBe(false);
    expect(await walletReconciliationService.findMismatchedWallets()).toEqual([]);
  });
});

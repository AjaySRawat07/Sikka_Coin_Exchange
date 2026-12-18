import { describe, it, expect, beforeAll, beforeEach, afterAll, vi } from "vitest";
import request from "supertest";
import { Redis } from "ioredis";
import {
  AssetType,
  MarketStatus,
  OrderSide,
  Prisma,
  UserStatus,
  WalletScope,
} from "@prisma/client";
import app from "../../src/app.js";
import prisma from "../../src/config/prisma.js";
import { RedisConfigClient, type RedisLikeDriver } from "../../src/config/redis.js";
import { generateAccessToken } from "../../src/common/utils/token.js";
import { AiSpotsService } from "../../src/modules/ai/ai.spots.service.js";
import { AiTokenGuard } from "../../src/modules/ai/ai.token-guard.js";
import type { AiTextProvider } from "../../src/modules/ai/ai.provider.js";
import { depositService } from "../../src/modules/deposit/deposit.service.js";
import { binanceOracle } from "../../src/modules/market-data/binance-oracle.client.js";
import { orderService } from "../../src/modules/order/order.service.js";
import { demoGrantService } from "../../src/modules/wallet/demo-grant.service.js";
import { walletReconciliationService } from "../../src/modules/wallet/wallet.reconciliation.js";
import { resetTestDatabase } from "./helpers/db-reset.js";

let liveRedisDriver: Redis | null = null;
let liveRedisAvailable = false;

function buildInMemoryRedisDriver(): RedisLikeDriver {
  const store = new Map<string, string>();
  return {
    status: "ready",
    async get(k) {
      return store.get(k) ?? null;
    },
    async set(k, v, ...args) {
      const upper = args.map((a) => String(a).toUpperCase());
      if (upper.includes("NX") && store.has(k)) return null;
      store.set(k, v);
      return "OK";
    },
    async eval(script, _n, ...args) {
      const k = String(args[0]);
      if (script.includes("DEL")) {
        if (store.get(k) === String(args[1])) {
          store.delete(k);
          return 1;
        }
        return 0;
      }
      const next = (Number(store.get(k) ?? "0") || 0) + Number(args[1]);
      store.set(k, String(next));
      return next;
    },
    async call() {
      return "OK";
    },
    async quit() {
      return "OK";
    },
    disconnect() {},
  };
}

describe("AI Spots, Scope Isolation & Zero Ledger Drift (PostgreSQL sikka_test + Redis)", () => {
  beforeAll(async () => {
    const redisUrl = process.env.REDIS_URL?.trim() || "redis://127.0.0.1:6379";
    const probe = new Redis(redisUrl, {
      protocol: 2,
      connectTimeout: 600,
      maxRetriesPerRequest: 0,
      enableOfflineQueue: false,
      lazyConnect: true,
      retryStrategy: () => null,
    });
    probe.on("error", () => {});

    try {
      await probe.connect();
      const pong = await probe.ping();
      if (pong === "PONG") {
        liveRedisDriver = probe;
        liveRedisAvailable = true;
      } else {
        probe.disconnect();
      }
    } catch {
      probe.disconnect();
      console.info(
        "[ai-redis.integration] Local Redis daemon not running on 6379; skipping only live-socket Redis assertion.",
      );
    }
  });

  beforeEach(async () => {
    await resetTestDatabase();

    await prisma.asset.createMany({
      data: [
        {
          symbol: "BTC",
          name: "Bitcoin",
          type: AssetType.CRYPTO,
          precision: 8,
          minDeposit: new Prisma.Decimal("0.0001"),
          minWithdrawal: new Prisma.Decimal("0.0005"),
          isActive: true,
        },
        {
          symbol: "USDT",
          name: "Tether USD",
          type: AssetType.CRYPTO,
          precision: 6,
          minDeposit: new Prisma.Decimal("10"),
          minWithdrawal: new Prisma.Decimal("10"),
          isActive: true,
        },
        {
          symbol: "VUSD",
          name: "Virtual USD",
          type: AssetType.FIAT,
          precision: 2,
          isActive: true,
          isVirtual: true,
          canDeposit: false,
          canWithdraw: false,
        },
      ],
    });

    const [btc, usdt, vusd] = await Promise.all([
      prisma.asset.findUniqueOrThrow({ where: { symbol: "BTC" } }),
      prisma.asset.findUniqueOrThrow({ where: { symbol: "USDT" } }),
      prisma.asset.findUniqueOrThrow({ where: { symbol: "VUSD" } }),
    ]);

    await prisma.market.createMany({
      data: [
        {
          symbol: "BTC_USDT",
          baseAssetId: btc.id,
          quoteAssetId: usdt.id,
          scope: WalletScope.STANDARD,
          status: MarketStatus.TRADING,
          tickSize: new Prisma.Decimal("0.01"),
          stepSize: new Prisma.Decimal("0.0001"),
          minQty: new Prisma.Decimal("0.0001"),
          minNotional: new Prisma.Decimal("10"),
          makerFeeRate: new Prisma.Decimal("0.001"),
          takerFeeRate: new Prisma.Decimal("0.001"),
          externalSymbol: "BTCUSDT",
        },
        {
          symbol: "BTC_VUSD",
          baseAssetId: btc.id,
          quoteAssetId: vusd.id,
          scope: WalletScope.DEMO,
          status: MarketStatus.TRADING,
          tickSize: new Prisma.Decimal("0.01"),
          stepSize: new Prisma.Decimal("0.0001"),
          minQty: new Prisma.Decimal("0.0001"),
          minNotional: new Prisma.Decimal("10"),
          makerFeeRate: new Prisma.Decimal("0.001"),
          takerFeeRate: new Prisma.Decimal("0.001"),
          externalSymbol: "BTCUSDT",
        },
      ],
    });
  });

  afterAll(async () => {
    if (liveRedisDriver) {
      await liveRedisDriver.quit().catch(() => {});
    }
  });

  it("deduplicates concurrent BTC_USDT and BTC_VUSD briefs onto ONE shared externalSymbol cache entry (llmCalls === 1)", async () => {
    const spyTicker = vi.spyOn(binanceOracle, "getTicker").mockReturnValue({
      externalSymbol: "BTCUSDT",
      bestBid: new Prisma.Decimal("64990"),
      bestAsk: new Prisma.Decimal("65010"),
      bestBidQty: new Prisma.Decimal("1.0"),
      bestAskQty: new Prisma.Decimal("1.0"),
      midPrice: new Prisma.Decimal("65000"),
      spread: new Prisma.Decimal("20"),
      spreadBps: new Prisma.Decimal("3.08"),
      priceChangePercent24h: new Prisma.Decimal("1.80"),
      exchangeUpdateId: 99,
      receivedAt: Date.now(),
      isStale: false,
      source: "BINANCE_ORACLE",
    });

    let llmCalls = 0;
    const fakeProvider: AiTextProvider = {
      isEnabled: () => true,
      getPrimaryModel: () => "gemini-3.8-flash",
      getFallbackModel: () => "gemini-3.1-flash-lite",
      generate: async () => {
        llmCalls += 1;
        await new Promise((r) => setTimeout(r, 30));
        return {
          text: "24h +1.80% at 65,000 mid with 3.08 bps spread and 50% bid vs 50% ask.",
          model: "gemini-3.8-flash",
          tokensUsed: 72,
        };
      },
    };

    const redis = new RedisConfigClient(
      liveRedisAvailable && liveRedisDriver
        ? (liveRedisDriver as unknown as RedisLikeDriver)
        : buildInMemoryRedisDriver(),
    );
    const guard = new AiTokenGuard({ redis, provider: fakeProvider });
    const service = new AiSpotsService({ guard, nowFn: () => 1_765_000_000_000 });

    const [spotBrief, demoBrief] = await Promise.all([
      service.getMarketBrief("BTC_USDT"),
      service.getMarketBrief("BTC_VUSD"),
    ]);

    expect(llmCalls).toBe(1);
    expect(spotBrief.externalSymbol).toBe("BTCUSDT");
    expect(demoBrief.externalSymbol).toBe("BTCUSDT");
    expect(spotBrief.summary).toBe(demoBrief.summary);
    expect([spotBrief.aiMeta.cached, demoBrief.aiMeta.cached]).toContain(true);

    spyTicker.mockRestore();
  });

  it("isolates DEMO vs STANDARD trades in GET /api/behavior/profile and preserves 0 ledger drift after AI calls", async () => {
    const [alice, bob] = await Promise.all([
      prisma.user.create({
        data: { email: "alice-ai@sikka.test", passwordHash: "hash", status: UserStatus.ACTIVE },
      }),
      prisma.user.create({
        data: { email: "bob-ai@sikka.test", passwordHash: "hash", status: UserStatus.ACTIVE },
      }),
    ]);

    const aliceSession = await prisma.session.create({
      data: {
        userId: alice.id,
        tokenHash: "sess-hash-alice-ai",
        expiresAt: new Date(Date.now() + 3_600_000),
      },
    });
    const aliceJwt = await generateAccessToken({
      userId: alice.id,
      sessionId: aliceSession.id,
    });

    // Fund STANDARD wallets via DepositService + DEMO wallets via DemoGrantService
    await depositService.createDeposit({
      userId: alice.id,
      assetSymbol: "USDT",
      amount: "10000",
      idempotencyKey: "dep-alice-usdt",
    });
    await depositService.createDeposit({
      userId: bob.id,
      assetSymbol: "BTC",
      amount: "1",
      idempotencyKey: "dep-bob-btc",
    });
    await prisma.$transaction(async (tx) => {
      await demoGrantService.grantWelcomeBonusInTx(tx, alice.id, new Date());
    });

    // Execute 1 STANDARD trade on BTC_USDT (Alice buys 0.1 BTC @ 50,000 from Bob)
    await orderService.placeLimitOrder({
      userId: bob.id,
      marketSymbol: "BTC_USDT",
      side: OrderSide.SELL,
      price: "50000.00",
      quantity: "0.1000",
      idempotencyKey: "bob-sell-spot",
    });
    await orderService.placeLimitOrder({
      userId: alice.id,
      marketSymbol: "BTC_USDT",
      side: OrderSide.BUY,
      price: "50000.00",
      quantity: "0.1000",
      idempotencyKey: "alice-buy-spot",
    });

    // Verify STANDARD profile sees 1 fill while DEMO profile sees 0 fills
    const stdRes = await request(app)
      .get("/api/behavior/profile?scope=STANDARD")
      .set("Authorization", `Bearer ${aliceJwt}`);
    expect(stdRes.status).toBe(200);
    expect(stdRes.body.data.profile.totalFills).toBe(1);

    const demoRes = await request(app)
      .get("/api/behavior/profile?scope=DEMO")
      .set("Authorization", `Bearer ${aliceJwt}`);
    expect(demoRes.status).toBe(200);
    expect(demoRes.body.data.profile.totalFills).toBe(0);

    // Execute Spot 2 & Spot 3 AI calls and confirm zero wallet/ledger drift
    const checkRes = await request(app)
      .post("/api/ai/order-check")
      .set("Authorization", `Bearer ${aliceJwt}`)
      .send({
        marketSymbol: "BTC_VUSD",
        side: "BUY",
        price: "50000.00",
        quantity: "0.1000",
      });
    expect(checkRes.status).toBe(200);

    const coachRes = await request(app)
      .post("/api/ai/behavior-coach")
      .set("Authorization", `Bearer ${aliceJwt}`)
      .send({ scope: "STANDARD" });
    expect(coachRes.status).toBe(200);
    expect(coachRes.body.data.eligibleForLlm).toBe(false);

    const mismatched = await walletReconciliationService.findMismatchedWallets();
    expect(mismatched).toEqual([]);
  });

  it("verifies live Redis socket round-trip when REDIS_URL daemon is running", async (ctx) => {
    if (!liveRedisAvailable || !liveRedisDriver) {
      ctx.skip();
      return;
    }

    const client = new RedisConfigClient(liveRedisDriver as unknown as RedisLikeDriver);
    const key = `ai:it:ping:${Date.now()}`;
    expect(await client.setJson(key, { ok: true }, 10)).toBe(true);
    expect(await client.getJson<{ ok: boolean }>(key)).toEqual({ ok: true });
  });
});

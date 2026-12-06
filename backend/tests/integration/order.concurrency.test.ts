import { describe, it, expect, beforeEach, afterAll } from "vitest";
import {
  AssetType,
  LedgerEntryType,
  MarketStatus,
  OrderSide,
  OrderStatus,
  Prisma,
  UserStatus,
} from "@prisma/client";
import prisma from "../../src/config/prisma.js";
import { resetTestDatabase } from "./helpers/db-reset.js";
import { depositService } from "../../src/modules/deposit/deposit.service.js";
import { orderService } from "../../src/modules/order/order.service.js";
import { walletReconciliationService } from "../../src/modules/wallet/wallet.reconciliation.js";
import { BadRequestError, ConflictError } from "../../src/utils/errors.js";

describe("OMS & Market Constraints (Real PostgreSQL sikka_test)", () => {
  let userId: string;
  let btcAssetId: string;
  let usdtAssetId: string;
  let marketId: string;

  beforeEach(async () => {
    await resetTestDatabase();

    const user = await prisma.user.create({
      data: {
        email: "oms-trader@sikka.test",
        passwordHash: "hashed-password",
        status: UserStatus.ACTIVE,
      },
    });
    userId = user.id;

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
    btcAssetId = btc.id;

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
    usdtAssetId = usdt.id;

    const market = await prisma.market.create({
      data: {
        symbol: "BTC_USDT",
        baseAssetId: btcAssetId,
        quoteAssetId: usdtAssetId,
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
    marketId = market.id;
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  it("1. DB Constraint Sanity: rejects negative wallet balance, self-pair market, zero tickSize, and invalid order amounts", async () => {
    await expect(
      prisma.wallet.create({
        data: {
          userId,
          assetId: usdtAssetId,
          available: new Prisma.Decimal("-1"),
          locked: new Prisma.Decimal("0"),
        },
      }),
    ).rejects.toThrow();

    await expect(
      prisma.market.create({
        data: {
          symbol: "BTC_BTC",
          baseAssetId: btcAssetId,
          quoteAssetId: btcAssetId,
          status: MarketStatus.TRADING,
          tickSize: new Prisma.Decimal("0.01"),
          stepSize: new Prisma.Decimal("0.00001"),
          minQty: new Prisma.Decimal("0.0001"),
          minNotional: new Prisma.Decimal("10"),
          makerFeeRate: new Prisma.Decimal("0.001"),
          takerFeeRate: new Prisma.Decimal("0.001"),
        },
      }),
    ).rejects.toThrow();

    await expect(
      prisma.market.create({
        data: {
          symbol: "ZERO_TICK",
          baseAssetId: usdtAssetId,
          quoteAssetId: btcAssetId,
          status: MarketStatus.TRADING,
          tickSize: new Prisma.Decimal("0"),
          stepSize: new Prisma.Decimal("0.00001"),
          minQty: new Prisma.Decimal("0.0001"),
          minNotional: new Prisma.Decimal("10"),
          makerFeeRate: new Prisma.Decimal("0.001"),
          takerFeeRate: new Prisma.Decimal("0.001"),
        },
      }),
    ).rejects.toThrow();

    await expect(
      prisma.order.create({
        data: {
          userId,
          marketId,
          side: OrderSide.BUY,
          price: new Prisma.Decimal("0"),
          quantity: new Prisma.Decimal("1"),
          lockedAssetId: usdtAssetId,
          lockedAmount: new Prisma.Decimal("10"),
          remainingLockedAmount: new Prisma.Decimal("10"),
          idempotencyKey: "bad-order",
        },
      }),
    ).rejects.toThrow();
  });

  it("2. Concurrent Order Double-Spend: 5 simultaneous 600.60 USDT Limit BUYs on 1000 USDT balance allow only 1 OPEN order", async () => {
    const seeded = await depositService.createDeposit({
      userId,
      assetSymbol: "USDT",
      amount: "1000.00",
      idempotencyKey: "seed-usdt-order-spend",
    });

    // 50000 * 0.012 * (1 + 0.001) = 600.60 USDT locked per BUY order
    const results = await Promise.allSettled(
      Array.from({ length: 5 }, (_, i) =>
        orderService.placeLimitOrder({
          userId,
          marketSymbol: "BTC_USDT",
          side: OrderSide.BUY,
          price: "50000.00",
          quantity: "0.01200",
          idempotencyKey: `buy-storm-${i}`,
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

    expect(await prisma.order.count({ where: { userId, status: OrderStatus.OPEN } })).toBe(1);

    const wallet = await prisma.wallet.findUniqueOrThrow({ where: { id: seeded.wallet.id } });
    expect(wallet.available.equals(new Prisma.Decimal("399.4"))).toBe(true);
    expect(wallet.locked.equals(new Prisma.Decimal("600.6"))).toBe(true);

    expect(
      await prisma.ledgerEntry.count({
        where: { walletId: seeded.wallet.id, entryType: LedgerEntryType.ORDER_LOCK },
      }),
    ).toBe(1);

    const report = await walletReconciliationService.reconcileWallet(seeded.wallet.id);
    expect(report.isBalanced).toBe(true);
    expect(report.availableDrift.isZero()).toBe(true);
    expect(report.lockedDrift.isZero()).toBe(true);
  });

  it("3. Concurrent Double-Cancel Race: 5 simultaneous DELETE cancels refund remainingLockedAmount exactly once", async () => {
    const seeded = await depositService.createDeposit({
      userId,
      assetSymbol: "USDT",
      amount: "1000.00",
      idempotencyKey: "seed-usdt-cancel-race",
    });

    const placed = await orderService.placeLimitOrder({
      userId,
      marketSymbol: "BTC_USDT",
      side: OrderSide.BUY,
      price: "50000.00",
      quantity: "0.01200",
      idempotencyKey: "buy-to-cancel",
    });

    const cancelResults = await Promise.allSettled(
      Array.from({ length: 5 }, () => orderService.cancelOrder(userId, placed.order.id)),
    );

    const fulfilled = cancelResults.filter((r) => r.status === "fulfilled");
    const rejected = cancelResults.filter((r): r is PromiseRejectedResult => r.status === "rejected");

    expect(fulfilled).toHaveLength(1);
    expect(rejected).toHaveLength(4);
    for (const r of rejected) {
      expect(r.reason).toBeInstanceOf(ConflictError);
    }

    const order = await prisma.order.findUniqueOrThrow({ where: { id: placed.order.id } });
    expect(order.status).toBe(OrderStatus.CANCELLED);
    expect(order.remainingLockedAmount.isZero()).toBe(true);

    const wallet = await prisma.wallet.findUniqueOrThrow({ where: { id: seeded.wallet.id } });
    expect(wallet.available.equals(new Prisma.Decimal("1000"))).toBe(true);
    expect(wallet.locked.isZero()).toBe(true);

    expect(
      await prisma.ledgerEntry.count({
        where: {
          walletId: seeded.wallet.id,
          referenceType: "ORDER",
          referenceId: placed.order.id,
          entryType: LedgerEntryType.ORDER_UNLOCK,
        },
      }),
    ).toBe(1);

    const report = await walletReconciliationService.reconcileWallet(seeded.wallet.id);
    expect(report.isBalanced).toBe(true);
    expect(report.availableDrift.isZero()).toBe(true);
    expect(report.lockedDrift.isZero()).toBe(true);
  });
});

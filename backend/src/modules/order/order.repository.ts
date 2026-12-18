import crypto from "node:crypto";
import {
  LedgerEntryType,
  OrderSide,
  OrderStatus,
  OrderType,
  Prisma,
  WalletScope,
} from "@prisma/client";
import prisma from "../../config/prisma.js";
import { BadRequestError, ConflictError, NotFoundError } from "../../utils/errors.js";
import { walletSelect } from "../wallet/wallet.select.js";
import type { WalletRecord } from "../wallet/wallet.types.js";
import type { ListOrdersFilter, OrderMarketConfig, OrderRecord } from "./order.types.js";

const orderSelect = {
  id: true,
  userId: true,
  marketId: true,
  side: true,
  type: true,
  status: true,
  price: true,
  quantity: true,
  filledQuantity: true,
  lockedAssetId: true,
  lockedAmount: true,
  remainingLockedAmount: true,
  idempotencyKey: true,
  sequence: true,
  cancelledAt: true,
  createdAt: true,
  updatedAt: true,
  market: {
    select: {
      symbol: true,
      scope: true,
    },
  },
  lockedAsset: {
    select: {
      id: true,
      symbol: true,
      name: true,
      precision: true,
    },
  },
} satisfies Prisma.OrderSelect;

export interface PlaceLimitOrderParams {
  userId: string;
  marketId: string;
  marketSymbol: string;
  walletScope?: WalletScope;
  side: OrderSide;
  price: Prisma.Decimal;
  quantity: Prisma.Decimal;
  lockedAssetId: string;
  lockedAssetSymbol: string;
  requiredLock: Prisma.Decimal;
  idempotencyKey: string;
}

export class OrderRepository {
  async findMarketBySymbol(symbol: string): Promise<OrderMarketConfig | null> {
    return prisma.market.findUnique({
      where: { symbol },
      select: {
        id: true,
        symbol: true,
        scope: true,
        baseAssetId: true,
        quoteAssetId: true,
        status: true,
        tickSize: true,
        stepSize: true,
        minQty: true,
        minNotional: true,
        makerFeeRate: true,
        takerFeeRate: true,
        baseAsset: {
          select: { id: true, symbol: true, name: true, precision: true },
        },
        quoteAsset: {
          select: { id: true, symbol: true, name: true, precision: true },
        },
      },
    });
  }

  async findByUserAndIdempotencyKey(
    userId: string,
    idempotencyKey: string,
  ): Promise<OrderRecord | null> {
    return prisma.order.findUnique({
      where: {
        userId_idempotencyKey: {
          userId,
          idempotencyKey,
        },
      },
      select: orderSelect,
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

  async findAllByUserId(userId: string, filters: ListOrdersFilter = {}): Promise<OrderRecord[]> {
    return prisma.order.findMany({
      where: {
        userId,
        ...(filters.statuses?.length
          ? { status: { in: filters.statuses } }
          : filters.status
            ? { status: filters.status }
            : {}),
        ...(filters.marketSymbol ? { market: { symbol: filters.marketSymbol } } : {}),
      },
      select: orderSelect,
      orderBy: { createdAt: "desc" },
    });
  }

  async findByIdAndUserId(id: string, userId: string): Promise<OrderRecord | null> {
    return prisma.order.findFirst({
      where: { id, userId },
      select: orderSelect,
    });
  }

  async findOrderOwnership(
    id: string,
    userId: string,
  ): Promise<{ id: string; marketId: string } | null> {
    return prisma.order.findFirst({
      where: { id, userId },
      select: { id: true, marketId: true },
    });
  }

  async findRestingOrders(marketId?: string): Promise<
    Array<{
      id: string;
      userId: string;
      marketId: string;
      side: OrderSide;
      price: Prisma.Decimal;
      quantity: Prisma.Decimal;
      filledQuantity: Prisma.Decimal;
      sequence: bigint;
    }>
  > {
    return prisma.order.findMany({
      where: {
        ...(marketId ? { marketId } : {}),
        status: { in: [OrderStatus.OPEN, OrderStatus.PARTIALLY_FILLED] },
      },
      select: {
        id: true,
        userId: true,
        marketId: true,
        side: true,
        price: true,
        quantity: true,
        filledQuantity: true,
        sequence: true,
      },
      orderBy: { sequence: "asc" },
    });
  }

  async placeLimitOrder(
    params: PlaceLimitOrderParams,
  ): Promise<{ order: OrderRecord; wallet: WalletRecord; alreadyExisted: boolean }> {
    const {
      userId,
      marketId,
      marketSymbol,
      walletScope = WalletScope.STANDARD,
      side,
      price,
      quantity,
      lockedAssetId,
      lockedAssetSymbol,
      requiredLock,
      idempotencyKey,
    } = params;

    return prisma.$transaction(async (tx) => {
      const lockedRows = await tx.$queryRaw<
        Array<{ id: string; available: Prisma.Decimal; locked: Prisma.Decimal }>
      >`
        SELECT "id", "available", "locked"
        FROM "wallets"
        WHERE "user_id" = ${userId}
          AND "asset_id" = ${lockedAssetId}
          AND "scope" = ${walletScope}::"WalletScope"
        FOR UPDATE
      `;

      // Re-check inside lock so concurrent retries with identical key replay cleanly
      const existingInTx = await tx.order.findUnique({
        where: {
          userId_idempotencyKey: {
            userId,
            idempotencyKey,
          },
        },
        select: orderSelect,
      });

      if (existingInTx) {
        const currentWallet = await tx.wallet.findUnique({
          where: {
            userId_assetId_scope: {
              userId,
              assetId: existingInTx.lockedAssetId,
              scope: walletScope,
            },
          },
          select: walletSelect,
        });
        if (!currentWallet) {
          throw new Error(`Wallet missing for existing order ${existingInTx.id}`);
        }
        return {
          order: existingInTx,
          wallet: currentWallet,
          alreadyExisted: true,
        };
      }

      const walletRow = lockedRows[0];
      if (!walletRow) {
        throw new BadRequestError(`Insufficient ${lockedAssetSymbol} available balance`);
      }

      const availableBefore = new Prisma.Decimal(walletRow.available);
      const lockedBefore = new Prisma.Decimal(walletRow.locked);

      if (availableBefore.lt(requiredLock)) {
        throw new BadRequestError(`Insufficient ${lockedAssetSymbol} available balance`);
      }

      const availableAfter = availableBefore.minus(requiredLock);
      const lockedAfter = lockedBefore.plus(requiredLock);

      const order = await tx.order.create({
        data: {
          userId,
          marketId,
          side,
          type: OrderType.LIMIT,
          status: OrderStatus.OPEN,
          price,
          quantity,
          filledQuantity: new Prisma.Decimal(0),
          lockedAssetId,
          lockedAmount: requiredLock,
          remainingLockedAmount: requiredLock,
          idempotencyKey,
        },
        select: orderSelect,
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
          entryType: LedgerEntryType.ORDER_LOCK,
          availableDelta: requiredLock.negated(),
          lockedDelta: requiredLock,
          availableAfter,
          lockedAfter,
          referenceType: "ORDER",
          referenceId: order.id,
          idempotencyKey: `order:${order.id}:lock`,
          description: `Locked ${requiredLock.toFixed()} ${lockedAssetSymbol} for ${side} ${marketSymbol}`,
        },
      });

      return {
        order,
        wallet: updatedWallet,
        alreadyExisted: false,
      };
    });
  }

  async cancelOrder(
    orderId: string,
    userId: string,
  ): Promise<{ order: OrderRecord; wallet: WalletRecord }> {
    const now = new Date();

    return prisma.$transaction(async (tx) => {
      // Lock Order first, then Wallet—consistent lock order prevents deadlocks with settlement
      const orderRows = await tx.$queryRaw<
        Array<{
          id: string;
          user_id: string;
          status: OrderStatus;
          locked_asset_id: string;
          remaining_locked_amount: Prisma.Decimal;
          market_scope: WalletScope;
        }>
      >`
        SELECT o."id", o."user_id", o."status", o."locked_asset_id", o."remaining_locked_amount", m."scope" AS "market_scope"
        FROM "orders" o
        INNER JOIN "markets" m ON m."id" = o."market_id"
        WHERE o."id" = ${orderId}
        FOR UPDATE OF o
      `;

      const orderRow = orderRows[0];
      if (!orderRow || orderRow.user_id !== userId) {
        throw new NotFoundError("Order not found");
      }

      if (
        orderRow.status !== OrderStatus.OPEN &&
        orderRow.status !== OrderStatus.PARTIALLY_FILLED
      ) {
        throw new ConflictError(`Order cannot be cancelled in status ${orderRow.status}`);
      }

      const walletRows = await tx.$queryRaw<
        Array<{ id: string; available: Prisma.Decimal; locked: Prisma.Decimal }>
      >`
        SELECT "id", "available", "locked"
        FROM "wallets"
        WHERE "user_id" = ${userId}
          AND "asset_id" = ${orderRow.locked_asset_id}
          AND "scope" = ${orderRow.market_scope}::"WalletScope"
        FOR UPDATE
      `;

      const walletRow = walletRows[0];
      if (!walletRow) {
        throw new Error(`Locked wallet missing for order ${orderId}`);
      }

      const refundAmount = new Prisma.Decimal(orderRow.remaining_locked_amount);
      const availableBefore = new Prisma.Decimal(walletRow.available);
      const lockedBefore = new Prisma.Decimal(walletRow.locked);

      if (lockedBefore.lt(refundAmount)) {
        throw new ConflictError("Insufficient locked balance to cancel order");
      }

      const availableAfter = availableBefore.plus(refundAmount);
      const lockedAfter = lockedBefore.minus(refundAmount);

      const updatedOrder = await tx.order.update({
        where: { id: orderId },
        data: {
          status: OrderStatus.CANCELLED,
          remainingLockedAmount: new Prisma.Decimal(0),
          cancelledAt: now,
        },
        select: orderSelect,
      });

      const updatedWallet = await tx.wallet.update({
        where: { id: walletRow.id },
        data: {
          available: availableAfter,
          locked: lockedAfter,
        },
        select: walletSelect,
      });

      if (refundAmount.gt(0)) {
        await tx.ledgerEntry.create({
          data: {
            transactionId: crypto.randomUUID(),
            walletId: walletRow.id,
            entryType: LedgerEntryType.ORDER_UNLOCK,
            availableDelta: refundAmount,
            lockedDelta: refundAmount.negated(),
            availableAfter,
            lockedAfter,
            referenceType: "ORDER",
            referenceId: orderId,
            idempotencyKey: `order:${orderId}:unlock`,
            description: `Unlocked ${refundAmount.toFixed()} ${updatedOrder.lockedAsset.symbol} on order cancel`,
          },
        });
      }

      return {
        order: updatedOrder,
        wallet: updatedWallet,
      };
    });
  }
}

export const orderRepository = new OrderRepository();

import crypto from "node:crypto";
import {
  LedgerEntryType,
  OrderSide,
  OrderStatus,
  Prisma,
  UserStatus,
  WalletScope,
} from "@prisma/client";
import prisma from "../../config/prisma.js";
import { ConflictError } from "../../utils/errors.js";
import { walletSelect } from "../wallet/wallet.select.js";
import type { WalletRecord } from "../wallet/wallet.types.js";
import type { OrderRecord } from "../order/order.types.js";
import type {
  SettleMatchedOrderParams,
  SettleMatchedOrderResult,
  TradeRecord,
} from "./trade.types.js";

const SYSTEM_FEE_EMAIL = "fees@sikka.internal";
const DISABLED_PASSWORD_HASH =
  "$argon2id$v=19$m=19456,t=2,p=1$kOWqRCgAgB0u44xSDeSuuQ$9s5WDmNfs2zV9VJvJG3obm53nAM/S+k3irOi0+sCG6s";

const tradeSelect = {
  id: true,
  marketId: true,
  buyOrderId: true,
  sellOrderId: true,
  buyerId: true,
  sellerId: true,
  makerOrderId: true,
  takerOrderId: true,
  price: true,
  quantity: true,
  quoteAmount: true,
  buyerFee: true,
  sellerFee: true,
  sequence: true,
  createdAt: true,
  market: {
    select: {
      symbol: true,
      scope: true,
    },
  },
} satisfies Prisma.TradeSelect;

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

interface LockedOrderState {
  id: string;
  userId: string;
  side: OrderSide;
  status: OrderStatus;
  quantity: Prisma.Decimal;
  filledQuantity: Prisma.Decimal;
  lockedAssetId: string;
  remainingLockedAmount: Prisma.Decimal;
  touched: boolean;
}

interface LockedWalletState {
  id: string;
  userId: string;
  assetId: string;
  available: Prisma.Decimal;
  locked: Prisma.Decimal;
  dirty: boolean;
}

function walletKey(userId: string, assetId: string): string {
  return `${userId}:${assetId}`;
}

export class TradeRepository {
  async findMarketTrades(marketId: string, limit: number = 50): Promise<TradeRecord[]> {
    return prisma.trade.findMany({
      where: { marketId },
      select: tradeSelect,
      orderBy: { sequence: "desc" },
      take: limit,
    });
  }

  async findUserTrades(
    userId: string,
    limit: number = 50,
    filter?: { scope?: WalletScope; marketSymbol?: string },
  ): Promise<TradeRecord[]> {
    const marketFilter: Prisma.MarketWhereInput = {};
    if (filter?.scope) {
      marketFilter.scope = filter.scope;
    }
    if (filter?.marketSymbol) {
      marketFilter.symbol = filter.marketSymbol.trim().toUpperCase();
    }

    return prisma.trade.findMany({
      where: {
        OR: [{ buyerId: userId }, { sellerId: userId }],
        ...(Object.keys(marketFilter).length > 0 ? { market: marketFilter } : {}),
      },
      select: tradeSelect,
      orderBy: { sequence: "desc" },
      take: limit,
    });
  }

  async settleMatchedOrder(params: SettleMatchedOrderParams): Promise<SettleMatchedOrderResult> {
    const { takerOrderId, takerUserId, market, fills, stpTriggered } = params;
    const marketScope = market.scope ?? WalletScope.STANDARD;
    const now = new Date();

    return prisma.$transaction(async (tx) => {
      // 1. Ensure system fee user + all destination wallets exist before sorting IDs for FOR UPDATE
      await tx.$executeRaw`
        INSERT INTO "users" ("id", "email", "password_hash", "username", "status", "created_at", "updated_at")
        VALUES (${crypto.randomUUID()}, ${SYSTEM_FEE_EMAIL}, ${DISABLED_PASSWORD_HASH}, 'sikka_fees', 'CLOSED'::"UserStatus", ${now}, ${now})
        ON CONFLICT ("email") DO NOTHING
      `;

      const feeUsers = await tx.$queryRaw<Array<{ id: string }>>`
        SELECT "id" FROM "users" WHERE "email" = ${SYSTEM_FEE_EMAIL}
      `;
      const feeUserId = feeUsers[0]?.id;
      if (!feeUserId) {
        throw new Error("System fee account missing during trade settlement");
      }

      const requiredWalletPairs = new Map<string, { userId: string; assetId: string }>();
      const addWalletPair = (userId: string, assetId: string) => {
        requiredWalletPairs.set(walletKey(userId, assetId), { userId, assetId });
      };

      if (fills.length > 0) {
        addWalletPair(feeUserId, market.quoteAssetId);
      }

      for (const fill of fills) {
        addWalletPair(fill.buyerId, market.quoteAssetId);
        addWalletPair(fill.buyerId, market.baseAssetId);
        addWalletPair(fill.sellerId, market.baseAssetId);
        addWalletPair(fill.sellerId, market.quoteAssetId);
      }

      // Also ensure taker's locked wallet is present even when 0 fills occurred (e.g., pure STP)
      const takerPreview = await tx.order.findUnique({
        where: { id: takerOrderId },
        select: { lockedAssetId: true },
      });
      if (!takerPreview) {
        throw new Error(`Taker order ${takerOrderId} missing during settlement`);
      }
      addWalletPair(takerUserId, takerPreview.lockedAssetId);

      for (const pair of requiredWalletPairs.values()) {
        await tx.$executeRaw`
          INSERT INTO "wallets" ("id", "user_id", "asset_id", "scope", "available", "locked", "created_at", "updated_at")
          VALUES (${crypto.randomUUID()}, ${pair.userId}, ${pair.assetId}, ${marketScope}::"WalletScope", 0, 0, ${now}, ${now})
          ON CONFLICT ("user_id", "asset_id", "scope") DO NOTHING
        `;
      }

      // 2. Canonical lock order #1: sort all orderIds lexicographically and lock individually FOR UPDATE
      const uniqueOrderIds = Array.from(
        new Set([takerOrderId, ...fills.map((f) => f.makerOrderId)]),
      ).sort();

      const ordersById = new Map<string, LockedOrderState>();
      for (const orderId of uniqueOrderIds) {
        const rows = await tx.$queryRaw<
          Array<{
            id: string;
            user_id: string;
            side: OrderSide;
            status: OrderStatus;
            quantity: Prisma.Decimal;
            filled_quantity: Prisma.Decimal;
            locked_asset_id: string;
            remaining_locked_amount: Prisma.Decimal;
          }>
        >`
          SELECT "id", "user_id", "side", "status", "quantity", "filled_quantity", "locked_asset_id", "remaining_locked_amount"
          FROM "orders"
          WHERE "id" = ${orderId}
          FOR UPDATE
        `;

        const row = rows[0];
        if (!row) {
          throw new ConflictError(`Order ${orderId} no longer exists`);
        }

        if (row.status !== OrderStatus.OPEN && row.status !== OrderStatus.PARTIALLY_FILLED) {
          throw new ConflictError(`Order ${orderId} is no longer matchable (status: ${row.status})`);
        }

        ordersById.set(orderId, {
          id: row.id,
          userId: row.user_id,
          side: row.side,
          status: row.status,
          quantity: new Prisma.Decimal(row.quantity),
          filledQuantity: new Prisma.Decimal(row.filled_quantity),
          lockedAssetId: row.locked_asset_id,
          remainingLockedAmount: new Prisma.Decimal(row.remaining_locked_amount),
          touched: false,
        });
      }

      // 3. Canonical lock order #2: resolve walletIds, sort lexicographically, and lock FOR UPDATE
      const walletRowsMeta = await tx.wallet.findMany({
        where: {
          OR: Array.from(requiredWalletPairs.values()).map((p) => ({
            userId: p.userId,
            assetId: p.assetId,
            scope: marketScope,
          })),
        },
        select: { id: true, userId: true, assetId: true },
      });

      const sortedWalletIds = walletRowsMeta.map((w) => w.id).sort();
      const walletsById = new Map<string, LockedWalletState>();
      const walletIdByKey = new Map<string, string>();

      for (const wid of sortedWalletIds) {
        const rows = await tx.$queryRaw<
          Array<{
            id: string;
            user_id: string;
            asset_id: string;
            available: Prisma.Decimal;
            locked: Prisma.Decimal;
          }>
        >`
          SELECT "id", "user_id", "asset_id", "available", "locked"
          FROM "wallets"
          WHERE "id" = ${wid}
          FOR UPDATE
        `;

        const row = rows[0];
        if (!row) {
          throw new Error(`Wallet ${wid} missing after lock`);
        }

        const state: LockedWalletState = {
          id: row.id,
          userId: row.user_id,
          assetId: row.asset_id,
          available: new Prisma.Decimal(row.available),
          locked: new Prisma.Decimal(row.locked),
          dirty: false,
        };
        walletsById.set(row.id, state);
        walletIdByKey.set(walletKey(row.user_id, row.asset_id), row.id);
      }

      const getWallet = (userId: string, assetId: string): LockedWalletState => {
        const wid = walletIdByKey.get(walletKey(userId, assetId));
        const state = wid ? walletsById.get(wid) : undefined;
        if (!state) {
          throw new Error(`Locked wallet state missing for ${userId}:${assetId}`);
        }
        return state;
      };

      const ledgerQueue: Prisma.LedgerEntryCreateManyInput[] = [];
      const applyBalanceMove = (
        wallet: LockedWalletState,
        entryType: LedgerEntryType,
        availableDelta: Prisma.Decimal,
        lockedDelta: Prisma.Decimal,
        transactionId: string,
        referenceType: string,
        referenceId: string,
        idempotencyKey: string,
        description: string,
      ) => {
        if (availableDelta.isZero() && lockedDelta.isZero()) {
          return;
        }
        wallet.available = wallet.available.plus(availableDelta);
        wallet.locked = wallet.locked.plus(lockedDelta);
        wallet.dirty = true;

        if (wallet.available.lt(0) || wallet.locked.lt(0)) {
          throw new ConflictError(`Insufficient balance invariant violated on wallet ${wallet.id}`);
        }

        ledgerQueue.push({
          transactionId,
          walletId: wallet.id,
          entryType,
          availableDelta,
          lockedDelta,
          availableAfter: wallet.available,
          lockedAfter: wallet.locked,
          referenceType,
          referenceId,
          idempotencyKey,
          description,
        });
      };

      // 4. Execute Trade inserts + multi-wallet ledger entries for every matched fill
      const createdTrades: TradeRecord[] = [];
      const feeWallet = fills.length > 0 ? getWallet(feeUserId, market.quoteAssetId) : null;

      for (const fill of fills) {
        const buyOrder = ordersById.get(fill.buyOrderId);
        const sellOrder = ordersById.get(fill.sellOrderId);
        if (!buyOrder || !sellOrder) {
          throw new ConflictError("Matched order state missing");
        }

        const fillPrice = new Prisma.Decimal(fill.price.toFixed());
        const fillQty = new Prisma.Decimal(fill.quantity.toFixed());
        const quoteAmount = fillPrice.mul(fillQty);

        const isBuyerMaker = fill.makerOrderId === fill.buyOrderId;
        const buyerFeeRate = isBuyerMaker ? market.makerFeeRate : market.takerFeeRate;
        const sellerFeeRate = isBuyerMaker ? market.takerFeeRate : market.makerFeeRate;

        const feePrecision = market.quoteAsset?.precision ?? 18;
        const buyerFee = quoteAmount
          .mul(buyerFeeRate)
          .toDecimalPlaces(feePrecision, Prisma.Decimal.ROUND_DOWN);
        const sellerFee = quoteAmount
          .mul(sellerFeeRate)
          .toDecimalPlaces(feePrecision, Prisma.Decimal.ROUND_DOWN);

        // Guard remaining order quantities before committing
        if (
          buyOrder.filledQuantity.plus(fillQty).gt(buyOrder.quantity) ||
          sellOrder.filledQuantity.plus(fillQty).gt(sellOrder.quantity)
        ) {
          throw new ConflictError("Concurrent fill exceeded order quantity");
        }

        const buyerQuoteSpend = quoteAmount.plus(buyerFee);
        if (
          buyOrder.remainingLockedAmount.lt(buyerQuoteSpend) ||
          sellOrder.remainingLockedAmount.lt(fillQty)
        ) {
          throw new ConflictError("Order locked funds insufficient for settlement");
        }

        const trade = await tx.trade.create({
          data: {
            marketId: market.id,
            buyOrderId: fill.buyOrderId,
            sellOrderId: fill.sellOrderId,
            buyerId: fill.buyerId,
            sellerId: fill.sellerId,
            makerOrderId: fill.makerOrderId,
            takerOrderId: fill.takerOrderId,
            price: fillPrice,
            quantity: fillQty,
            quoteAmount,
            buyerFee,
            sellerFee,
          },
          select: tradeSelect,
        });
        createdTrades.push(trade);

        const txId = crypto.randomUUID();
        const buyerQuoteWallet = getWallet(fill.buyerId, market.quoteAssetId);
        const buyerBaseWallet = getWallet(fill.buyerId, market.baseAssetId);
        const sellerBaseWallet = getWallet(fill.sellerId, market.baseAssetId);
        const sellerQuoteWallet = getWallet(fill.sellerId, market.quoteAssetId);

        // Buyer: pay locked quote + fee, receive base asset
        applyBalanceMove(
          buyerQuoteWallet,
          LedgerEntryType.TRADE_DEBIT,
          new Prisma.Decimal(0),
          quoteAmount.negated(),
          txId,
          "TRADE",
          trade.id,
          `trade:${trade.id}:buyer:debit`,
          `Spent ${quoteAmount.toFixed()} ${market.quoteAsset.symbol} on ${market.symbol} trade`,
        );
        if (buyerFee.gt(0)) {
          applyBalanceMove(
            buyerQuoteWallet,
            LedgerEntryType.FEE,
            new Prisma.Decimal(0),
            buyerFee.negated(),
            txId,
            "TRADE",
            trade.id,
            `trade:${trade.id}:buyer:fee`,
            `Paid ${buyerFee.toFixed()} ${market.quoteAsset.symbol} buyer fee`,
          );
        }
        applyBalanceMove(
          buyerBaseWallet,
          LedgerEntryType.TRADE_CREDIT,
          fillQty,
          new Prisma.Decimal(0),
          txId,
          "TRADE",
          trade.id,
          `trade:${trade.id}:buyer:credit`,
          `Received ${fillQty.toFixed()} ${market.baseAsset.symbol} from trade`,
        );

        // Seller: debit locked base, receive quote minus fee
        applyBalanceMove(
          sellerBaseWallet,
          LedgerEntryType.TRADE_DEBIT,
          new Prisma.Decimal(0),
          fillQty.negated(),
          txId,
          "TRADE",
          trade.id,
          `trade:${trade.id}:seller:debit`,
          `Sold ${fillQty.toFixed()} ${market.baseAsset.symbol} on ${market.symbol} trade`,
        );
        applyBalanceMove(
          sellerQuoteWallet,
          LedgerEntryType.TRADE_CREDIT,
          quoteAmount,
          new Prisma.Decimal(0),
          txId,
          "TRADE",
          trade.id,
          `trade:${trade.id}:seller:credit`,
          `Received ${quoteAmount.toFixed()} ${market.quoteAsset.symbol} from trade`,
        );
        if (sellerFee.gt(0)) {
          applyBalanceMove(
            sellerQuoteWallet,
            LedgerEntryType.FEE,
            sellerFee.negated(),
            new Prisma.Decimal(0),
            txId,
            "TRADE",
            trade.id,
            `trade:${trade.id}:seller:fee`,
            `Paid ${sellerFee.toFixed()} ${market.quoteAsset.symbol} seller fee`,
          );
        }

        // Exchange Fee Account: credit buyerFee + sellerFee in quote asset (zero-sum)
        const totalFee = buyerFee.plus(sellerFee);
        if (totalFee.gt(0) && feeWallet) {
          applyBalanceMove(
            feeWallet,
            LedgerEntryType.FEE,
            totalFee,
            new Prisma.Decimal(0),
            txId,
            "TRADE",
            trade.id,
            `trade:${trade.id}:exchange:fee`,
            `Collected ${totalFee.toFixed()} ${market.quoteAsset.symbol} trade fees`,
          );
        }

        buyOrder.filledQuantity = buyOrder.filledQuantity.plus(fillQty);
        buyOrder.remainingLockedAmount = buyOrder.remainingLockedAmount.minus(buyerQuoteSpend);
        buyOrder.touched = true;

        sellOrder.filledQuantity = sellOrder.filledQuantity.plus(fillQty);
        sellOrder.remainingLockedAmount = sellOrder.remainingLockedAmount.minus(fillQty);
        sellOrder.touched = true;
      }

      // 5. Finalize order statuses + refund buyer price-improvement / STP remaining locked funds
      let updatedTakerOrder: OrderRecord | null = null;

      for (const orderState of ordersById.values()) {
        const isTaker = orderState.id === takerOrderId;
        if (!orderState.touched && !(isTaker && stpTriggered)) {
          continue;
        }

        const isFullyFilled = orderState.filledQuantity.eq(orderState.quantity);
        let nextStatus: OrderStatus;
        let cancelledAt: Date | null = null;

        if (isFullyFilled) {
          nextStatus = OrderStatus.FILLED;
        } else if (isTaker && stpTriggered) {
          nextStatus = orderState.filledQuantity.gt(0)
            ? OrderStatus.CANCELLED
            : OrderStatus.REJECTED;
          cancelledAt = now;
        } else {
          nextStatus = OrderStatus.PARTIALLY_FILLED;
        }

        const shouldRefundRemainder =
          nextStatus === OrderStatus.FILLED ||
          nextStatus === OrderStatus.CANCELLED ||
          nextStatus === OrderStatus.REJECTED;

        if (shouldRefundRemainder && orderState.remainingLockedAmount.gt(0)) {
          const refund = orderState.remainingLockedAmount;
          const refundWallet = getWallet(orderState.userId, orderState.lockedAssetId);
          const reasonKey =
            nextStatus === OrderStatus.FILLED ? "price-improvement-refund" : "stp-unlock";

          applyBalanceMove(
            refundWallet,
            LedgerEntryType.ORDER_UNLOCK,
            refund,
            refund.negated(),
            crypto.randomUUID(),
            "ORDER",
            orderState.id,
            `order:${orderState.id}:${reasonKey}`,
            `Unlocked ${refund.toFixed()} excess locked funds for order ${orderState.id}`,
          );
          orderState.remainingLockedAmount = new Prisma.Decimal(0);
        }

        const persistedOrder = await tx.order.update({
          where: { id: orderState.id },
          data: {
            status: nextStatus,
            filledQuantity: orderState.filledQuantity,
            remainingLockedAmount: orderState.remainingLockedAmount,
            ...(cancelledAt ? { cancelledAt } : {}),
          },
          select: orderSelect,
        });

        if (isTaker) {
          updatedTakerOrder = persistedOrder;
        }
      }

      const persistedTakerOrder: OrderRecord =
        updatedTakerOrder ??
        (await tx.order.findUniqueOrThrow({
          where: { id: takerOrderId },
          select: orderSelect,
        }));

      // 6. Persist dirty wallets & insert all ledger entries atomically
      let updatedTakerWallet: WalletRecord | null = null;
      const takerLockedWalletId = walletIdByKey.get(
        walletKey(takerUserId, persistedTakerOrder.lockedAssetId),
      );

      for (const wallet of walletsById.values()) {
        if (!wallet.dirty) {
          continue;
        }

        const saved = await tx.wallet.update({
          where: { id: wallet.id },
          data: {
            available: wallet.available,
            locked: wallet.locked,
          },
          select: walletSelect,
        });

        if (wallet.id === takerLockedWalletId) {
          updatedTakerWallet = saved;
        }
      }

      if (!updatedTakerWallet && takerLockedWalletId) {
        updatedTakerWallet = await tx.wallet.findUniqueOrThrow({
          where: { id: takerLockedWalletId },
          select: walletSelect,
        });
      }

      if (ledgerQueue.length > 0) {
        await tx.ledgerEntry.createMany({ data: ledgerQueue });
      }

      if (!updatedTakerWallet) {
        throw new Error(`Taker wallet missing after settlement for order ${takerOrderId}`);
      }

      return {
        trades: createdTrades,
        takerOrder: persistedTakerOrder,
        takerWallet: updatedTakerWallet,
      };
    });
  }
}

export const tradeRepository = new TradeRepository();

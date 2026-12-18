import type {
  MarketStatus,
  OrderSide,
  OrderStatus,
  OrderType,
  Prisma,
  WalletScope,
} from "@prisma/client";
import type { WalletWithTotal } from "../wallet/wallet.types.js";

export interface CreateOrderInput {
  userId: string;
  marketSymbol: string;
  side: OrderSide;
  price: string;
  quantity: string;
  idempotencyKey: string;
}

export interface ListOrdersFilter {
  marketSymbol?: string;
  status?: OrderStatus;
  statuses?: OrderStatus[];
}

export interface OrderAssetSummary {
  id: string;
  symbol: string;
  name: string;
  precision: number;
}

export interface OrderMarketConfig {
  id: string;
  symbol: string;
  scope?: WalletScope;
  baseAssetId: string;
  quoteAssetId: string;
  status: MarketStatus;
  tickSize: Prisma.Decimal;
  stepSize: Prisma.Decimal;
  minQty: Prisma.Decimal;
  minNotional: Prisma.Decimal;
  makerFeeRate: Prisma.Decimal;
  takerFeeRate: Prisma.Decimal;
  baseAsset: OrderAssetSummary;
  quoteAsset: OrderAssetSummary;
}

export interface OrderRecord {
  id: string;
  userId: string;
  marketId: string;
  side: OrderSide;
  type: OrderType;
  status: OrderStatus;
  price: Prisma.Decimal;
  quantity: Prisma.Decimal;
  filledQuantity: Prisma.Decimal;
  lockedAssetId: string;
  lockedAmount: Prisma.Decimal;
  remainingLockedAmount: Prisma.Decimal;
  idempotencyKey: string;
  sequence: bigint;
  cancelledAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
  market: {
    symbol: string;
    scope?: WalletScope;
  };
  lockedAsset: OrderAssetSummary;
}

export interface CreateOrderResult {
  order: OrderRecord;
  wallet: WalletWithTotal;
  idempotentReplay: boolean;
}

export interface CancelOrderResult {
  order: OrderRecord;
  wallet: WalletWithTotal;
}

export interface SerializedOrder {
  id: string;
  userId: string;
  marketId: string;
  marketSymbol: string;
  marketScope?: WalletScope;
  side: OrderSide;
  type: OrderType;
  status: OrderStatus;
  price: string;
  quantity: string;
  filledQuantity: string;
  lockedAsset: OrderAssetSummary;
  lockedAmount: string;
  remainingLockedAmount: string;
  idempotencyKey: string;
  sequence: string;
  cancelledAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

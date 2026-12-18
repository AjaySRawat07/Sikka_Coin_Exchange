import type { Prisma, WalletScope } from "@prisma/client";
import type { MatchFill } from "../matching/matching.types.js";
import type { OrderMarketConfig, OrderRecord } from "../order/order.types.js";
import type { WalletRecord } from "../wallet/wallet.types.js";

export interface TradeRecord {
  id: string;
  marketId: string;
  buyOrderId: string;
  sellOrderId: string;
  buyerId: string;
  sellerId: string;
  makerOrderId: string;
  takerOrderId: string;
  price: Prisma.Decimal;
  quantity: Prisma.Decimal;
  quoteAmount: Prisma.Decimal;
  buyerFee: Prisma.Decimal;
  sellerFee: Prisma.Decimal;
  sequence: bigint;
  createdAt: Date;
  market: {
    symbol: string;
    scope?: WalletScope;
  };
}

export interface SerializedTrade {
  id: string;
  marketId: string;
  marketSymbol: string;
  buyOrderId: string;
  sellOrderId: string;
  buyerId: string;
  sellerId: string;
  makerOrderId: string;
  takerOrderId: string;
  price: string;
  quantity: string;
  quoteAmount: string;
  buyerFee: string;
  sellerFee: string;
  sequence: string;
  createdAt: Date;
}

export interface SettleMatchedOrderParams {
  takerOrderId: string;
  takerUserId: string;
  market: OrderMarketConfig;
  fills: MatchFill[];
  stpTriggered: boolean;
}

export interface SettleMatchedOrderResult {
  trades: TradeRecord[];
  takerOrder: OrderRecord;
  takerWallet: WalletRecord;
}

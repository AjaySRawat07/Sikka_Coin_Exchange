import type { Decimal } from "decimal.js";

export type MatchingSide = "BUY" | "SELL";

export interface BookOrder {
  id: string;
  userId: string;
  marketId: string;
  side: MatchingSide;
  price: Decimal;
  quantity: Decimal;
  remainingQty: Decimal;
  sequence: bigint;
}

export interface MatchFill {
  makerOrderId: string;
  takerOrderId: string;
  buyOrderId: string;
  sellOrderId: string;
  buyerId: string;
  sellerId: string;
  makerUserId: string;
  takerUserId: string;
  price: Decimal;
  quantity: Decimal;
  quoteAmount: Decimal;
  makerRemainingQtyAfter: Decimal;
  makerFilled: boolean;
}

export interface MatchResult {
  fills: MatchFill[];
  remainingQty: Decimal;
  restingOnBook: boolean;
  stpTriggered: boolean;
}

export type PriceLevelTuple = [price: string, totalQty: string];

export interface OrderBookSnapshot {
  marketId: string;
  bids: PriceLevelTuple[];
  asks: PriceLevelTuple[];
  lastSequence: string;
}

import type { WalletScope } from "./wallet";

export type OrderSide = "BUY" | "SELL";
export type OrderType = "LIMIT";
export type OrderStatus =
  | "OPEN"
  | "PARTIALLY_FILLED"
  | "FILLED"
  | "CANCELLED"
  | "REJECTED";

export interface OrderDTO {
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
  lockedAsset: {
    id: string;
    symbol: string;
    name: string;
    precision: number;
  };
  lockedAmount: string;
  remainingLockedAmount: string;
  idempotencyKey: string;
  sequence: string;
  cancelledAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface UserTradeDTO {
  id: string;
  marketSymbol: string;
  scope?: WalletScope;
  orderId: string;
  side: OrderSide;
  role: "MAKER" | "TAKER";
  price: string;
  quantity: string;
  quoteAmount: string;
  fee: string;
  sequence: string;
  createdAt: string;
}

export interface CreateOrderPayload {
  marketSymbol: string;
  side: OrderSide;
  type?: "LIMIT";
  price: string;
  quantity: string;
}

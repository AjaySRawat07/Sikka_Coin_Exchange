import type { OrderBookSnapshot } from "../matching/matching.types.js";
import type { TickerSnapshot } from "../market-data/price-oracle.interface.js";
import type { SerializedMarketTicker } from "../market/market.types.js";

export type RealtimeChannelPrefix = "orderbook" | "trades" | "ticker";

export interface PublicTradePayload {
  id: string;
  marketSymbol: string;
  price: string;
  quantity: string;
  quoteAmount: string;
  takerSide: "BUY" | "SELL";
  sequence: string;
  createdAt: string;
}

export interface PublicOrderBookPayload {
  symbol: string;
  bids: OrderBookSnapshot["bids"];
  asks: OrderBookSnapshot["asks"];
  lastSequence: string;
}

export type PublicTickerPayload = SerializedMarketTicker;

export interface OrderBookChangedEvent {
  marketSymbol: string;
  snapshot: OrderBookSnapshot;
}

export interface TradeExecutedEvent {
  marketSymbol: string;
  trade: PublicTradePayload;
}

export interface TickerUpdatedEvent {
  externalSymbol: string;
  snapshot: TickerSnapshot;
}

export interface RealtimeEventMap {
  "orderbook:changed": OrderBookChangedEvent;
  "trade:executed": TradeExecutedEvent;
  "ticker:updated": TickerUpdatedEvent;
}

export type ClientWsMessage =
  | { op: "subscribe"; channel: string }
  | { op: "unsubscribe"; channel: string }
  | { op: "ping" };

export type ServerWsPushMessage =
  | {
    channel: string;
    type: "snapshot";
    sequence: string;
    data: PublicOrderBookPayload;
  }
  | {
    channel: string;
    type: "trade";
    sequence: string;
    data: PublicTradePayload;
  }
  | {
    channel: string;
    type: "ticker";
    data: PublicTickerPayload;
  };

export type ServerWsControlMessage =
  | { op: "pong" }
  | { op: "subscribed"; channel: string }
  | { op: "unsubscribed"; channel: string }
  | { op: "error"; code: string; message: string };

export type ServerWsMessage = ServerWsPushMessage | ServerWsControlMessage;

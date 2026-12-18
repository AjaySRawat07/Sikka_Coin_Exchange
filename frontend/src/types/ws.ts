import type { OrderBookDTO, PublicTradeDTO, TickerDTO } from "./market";

export type WsConnectionStatus =
  | "connecting"
  | "connected"
  | "reconnecting"
  | "fallback"
  | "disconnected";

export type ClientWsMessage =
  | { op: "subscribe"; channel: string }
  | { op: "unsubscribe"; channel: string }
  | { op: "ping" };

export type ServerWsPushMessage =
  | {
      channel: string;
      type: "snapshot";
      sequence: string;
      data: OrderBookDTO;
    }
  | {
      channel: string;
      type: "trade";
      sequence: string;
      data: PublicTradeDTO;
    }
  | {
      channel: string;
      type: "ticker";
      data: TickerDTO;
    };

export type ServerWsControlMessage =
  | { op: "pong" }
  | { op: "subscribed"; channel: string }
  | { op: "unsubscribed"; channel: string }
  | { op: "error"; code: string; message: string };

export type ServerWsMessage = ServerWsPushMessage | ServerWsControlMessage;

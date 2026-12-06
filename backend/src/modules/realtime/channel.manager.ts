import WebSocket from "ws";
import { marketSymbolSchema } from "../../common/schemas/financial.schema.js";
import type { RealtimeChannelPrefix, ServerWsMessage } from "./realtime.types.js";

const VALID_CHANNEL_PREFIXES = new Set<RealtimeChannelPrefix>(["orderbook", "trades", "ticker"]);

export interface SocketLike {
  readyState: number;
  send(data: string): void;
}

export interface ParsedRealtimeChannel {
  channel: string;
  prefix: RealtimeChannelPrefix;
  symbol: string;
}

export type SubscribeResult =
  | ({ ok: true } & ParsedRealtimeChannel)
  | { ok: false; code: string; message: string };

export type UnsubscribeResult =
  | { ok: true; channel: string; removed: boolean }
  | { ok: false; code: string; message: string };

export function parseRealtimeChannel(rawChannel: unknown): ParsedRealtimeChannel | null {
  if (typeof rawChannel !== "string") {
    return null;
  }

  const trimmed = rawChannel.trim();
  const colonIdx = trimmed.indexOf(":");
  if (colonIdx <= 0 || colonIdx !== trimmed.lastIndexOf(":")) {
    return null;
  }

  const prefix = trimmed.slice(0, colonIdx).toLowerCase();
  if (!VALID_CHANNEL_PREFIXES.has(prefix as RealtimeChannelPrefix)) {
    return null;
  }

  const parsedSymbol = marketSymbolSchema.safeParse(trimmed.slice(colonIdx + 1));
  if (!parsedSymbol.success) {
    return null;
  }

  const symbol = parsedSymbol.data;
  const typedPrefix = prefix as RealtimeChannelPrefix;

  return {
    channel: `${typedPrefix}:${symbol}`,
    prefix: typedPrefix,
    symbol,
  };
}

/**
 * Bidirectional socket ↔ channel registry enabling O(1) broadcast fan-out
 * and complete subscription cleanup when a client disconnects.
 */
export class ChannelManager {
  private readonly channelToClients = new Map<string, Set<SocketLike>>();
  private readonly clientToChannels = new Map<SocketLike, Set<string>>();
  private supportedMarkets = new Set<string>();

  constructor(initialMarkets: Iterable<string> = []) {
    this.setSupportedMarkets(initialMarkets);
  }

  setSupportedMarkets(symbols: Iterable<string>): void {
    const next = new Set<string>();
    for (const symbol of symbols) {
      const normalized = symbol.trim().toUpperCase();
      if (normalized) {
        next.add(normalized);
      }
    }
    this.supportedMarkets = next;
  }

  hasMarket(symbol: string): boolean {
    return this.supportedMarkets.has(symbol.trim().toUpperCase());
  }

  subscribe(ws: SocketLike, rawChannel: unknown): SubscribeResult {
    const parsed = parseRealtimeChannel(rawChannel);
    if (!parsed) {
      return {
        ok: false,
        code: "INVALID_CHANNEL",
        message: "Channel must match orderbook:<SYMBOL>, trades:<SYMBOL>, or ticker:<SYMBOL>",
      };
    }

    if (!this.supportedMarkets.has(parsed.symbol)) {
      return {
        ok: false,
        code: "UNKNOWN_MARKET",
        message: `Market '${parsed.symbol}' is not available`,
      };
    }

    let clients = this.channelToClients.get(parsed.channel);
    if (!clients) {
      clients = new Set<SocketLike>();
      this.channelToClients.set(parsed.channel, clients);
    }
    clients.add(ws);

    let channels = this.clientToChannels.get(ws);
    if (!channels) {
      channels = new Set<string>();
      this.clientToChannels.set(ws, channels);
    }
    channels.add(parsed.channel);

    return { ok: true, ...parsed };
  }

  unsubscribe(ws: SocketLike, rawChannel: unknown): UnsubscribeResult {
    const parsed = parseRealtimeChannel(rawChannel);
    if (!parsed) {
      return {
        ok: false,
        code: "INVALID_CHANNEL",
        message: "Channel must match orderbook:<SYMBOL>, trades:<SYMBOL>, or ticker:<SYMBOL>",
      };
    }

    let removed = false;
    const clients = this.channelToClients.get(parsed.channel);
    if (clients) {
      removed = clients.delete(ws);
      if (clients.size === 0) {
        this.channelToClients.delete(parsed.channel);
      }
    }

    const channels = this.clientToChannels.get(ws);
    if (channels) {
      channels.delete(parsed.channel);
      if (channels.size === 0) {
        this.clientToChannels.delete(ws);
      }
    }

    return { ok: true, channel: parsed.channel, removed };
  }

  removeClient(ws: SocketLike): void {
    const channels = this.clientToChannels.get(ws);
    if (!channels) {
      return;
    }

    for (const channel of channels) {
      const clients = this.channelToClients.get(channel);
      if (clients) {
        clients.delete(ws);
        if (clients.size === 0) {
          this.channelToClients.delete(channel);
        }
      }
    }

    this.clientToChannels.delete(ws);
  }

  broadcast(channel: string, payload: ServerWsMessage): number {
    const clients = this.channelToClients.get(channel);
    if (!clients || clients.size === 0) {
      return 0;
    }

    // Serialize once for all subscribers on the channel
    const serialized = JSON.stringify(payload);
    let sent = 0;

    for (const client of clients) {
      if (client.readyState !== WebSocket.OPEN) {
        continue;
      }

      try {
        client.send(serialized);
        sent += 1;
      } catch (error) {
        console.warn(`WebSocket send failed on channel ${channel}:`, error);
      }
    }

    return sent;
  }

  getSubscriberCount(channel: string): number {
    return this.channelToClients.get(channel)?.size ?? 0;
  }

  getActiveChannelCount(): number {
    return this.channelToClients.size;
  }

  getClientCount(): number {
    return this.clientToChannels.size;
  }

  getClientChannels(ws: SocketLike): string[] {
    return Array.from(this.clientToChannels.get(ws) ?? []);
  }

  clear(): void {
    this.channelToClients.clear();
    this.clientToChannels.clear();
  }
}

export const channelManager = new ChannelManager();

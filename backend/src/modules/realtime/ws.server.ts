import type { Server as HttpServer } from "node:http";
import WebSocket, { WebSocketServer, type RawData } from "ws";
import { bookRegistry } from "../matching/book-registry.js";
import type { OrderBookSnapshot } from "../matching/matching.types.js";
import { binanceOracle } from "../market-data/binance-oracle.client.js";
import type { TickerSnapshot } from "../market-data/price-oracle.interface.js";
import { marketRepository } from "../market/market.repository.js";
import { serializeTicker } from "../market/market.serializer.js";
import type { MarketRecord } from "../market/market.types.js";
import { ChannelManager, type SocketLike } from "./channel.manager.js";
import { eventBus, type RealtimeEventBus } from "./event-bus.js";
import type { ServerWsMessage } from "./realtime.types.js";
import { wsActiveConnectionsGauge } from "../../infra/metrics.js";

const DEFAULT_WS_PATH = "/ws";
const DEFAULT_MAX_PAYLOAD_BYTES = 64 * 1024;
const DEFAULT_HEARTBEAT_INTERVAL_MS = 30_000;
const SNAPSHOT_DEPTH = 20;

interface MarketMeta {
  id: string;
  symbol: string;
  externalSymbol: string | null;
}

export interface RealtimeWsServerOptions {
  eventBus?: RealtimeEventBus;
  channelManager?: ChannelManager;
  loadMarkets?: () => Promise<Pick<MarketRecord, "id" | "symbol" | "externalSymbol">[]>;
  getSnapshot?: (marketId: string, depth: number) => OrderBookSnapshot;
  getTicker?: (externalSymbol: string) => TickerSnapshot | null;
  heartbeatIntervalMs?: number;
  path?: string;
  maxPayloadBytes?: number;
}

function rawDataToString(data: RawData): string {
  if (typeof data === "string") {
    return data;
  }
  if (Buffer.isBuffer(data)) {
    return data.toString("utf8");
  }
  if (Array.isArray(data)) {
    return Buffer.concat(data).toString("utf8");
  }
  return Buffer.from(data).toString("utf8");
}

function sendJson(ws: SocketLike, payload: ServerWsMessage): void {
  if (ws.readyState !== WebSocket.OPEN) {
    return;
  }

  try {
    ws.send(JSON.stringify(payload));
  } catch (error) {
    console.warn("WebSocket send failed:", error);
  }
}

export class RealtimeWsServer {
  private readonly bus: RealtimeEventBus;
  private readonly channels: ChannelManager;
  private readonly loadMarkets: () => Promise<
    Pick<MarketRecord, "id" | "symbol" | "externalSymbol">[]
  >;
  private readonly getSnapshot: (marketId: string, depth: number) => OrderBookSnapshot;
  private readonly getTicker: (externalSymbol: string) => TickerSnapshot | null;
  private readonly heartbeatIntervalMs: number;
  private readonly path: string;
  private readonly maxPayloadBytes: number;

  private readonly marketsBySymbol = new Map<string, MarketMeta>();
  private readonly externalToMarkets = new Map<string, string[]>();
  private readonly isAliveMap = new WeakMap<WebSocket, boolean>();

  private wss: WebSocketServer | null = null;
  private heartbeatTimer: ReturnType<typeof setInterval> | null = null;
  private busUnsubscribers: Array<() => void> = [];

  constructor(options: RealtimeWsServerOptions = {}) {
    this.bus = options.eventBus ?? eventBus;
    this.channels = options.channelManager ?? new ChannelManager();
    this.loadMarkets = options.loadMarkets ?? (() => marketRepository.findAll());
    this.getSnapshot =
      options.getSnapshot ?? ((marketId, depth) => bookRegistry.getSnapshot(marketId, depth));
    this.getTicker = options.getTicker ?? ((ext) => binanceOracle.getTicker(ext));
    this.heartbeatIntervalMs = options.heartbeatIntervalMs ?? DEFAULT_HEARTBEAT_INTERVAL_MS;
    this.path = options.path ?? DEFAULT_WS_PATH;
    this.maxPayloadBytes = options.maxPayloadBytes ?? DEFAULT_MAX_PAYLOAD_BYTES;
  }

  async refreshMarkets(): Promise<void> {
    const markets = await this.loadMarkets();
    this.marketsBySymbol.clear();
    this.externalToMarkets.clear();

    const supported: string[] = [];
    for (const market of markets) {
      const symbol = market.symbol.trim().toUpperCase();
      const externalSymbol = market.externalSymbol ? market.externalSymbol.trim().toUpperCase() : null;

      this.marketsBySymbol.set(symbol, {
        id: market.id,
        symbol,
        externalSymbol,
      });
      supported.push(symbol);

      if (externalSymbol) {
        const list = this.externalToMarkets.get(externalSymbol) ?? [];
        list.push(symbol);
        this.externalToMarkets.set(externalSymbol, list);
      }
    }

    this.channels.setSupportedMarkets(supported);
  }

  async attach(server: HttpServer): Promise<void> {
    if (this.wss) {
      throw new Error("RealtimeWsServer is already attached");
    }

    await this.refreshMarkets();

    const wss = new WebSocketServer({
      server,
      path: this.path,
      maxPayload: this.maxPayloadBytes,
    });
    this.wss = wss;

    wss.on("error", (err) => {
      console.warn("WebSocketServer error:", err.message);
    });

    wss.on("connection", (ws) => {
      this.handleConnection(ws);
    });

    this.subscribeToBus();
    this.startHeartbeat();
  }

  runHeartbeatTick(): void {
    if (!this.wss) {
      return;
    }

    for (const client of this.wss.clients) {
      if (this.isAliveMap.get(client) === false) {
        this.channels.removeClient(client);
        this.isAliveMap.delete(client);
        client.terminate();
        continue;
      }

      this.isAliveMap.set(client, false);
      if (client.readyState === WebSocket.OPEN) {
        client.ping();
      }
    }
    wsActiveConnectionsGauge.set(this.wss.clients.size);
  }

  async close(): Promise<void> {
    if (this.heartbeatTimer) {
      clearInterval(this.heartbeatTimer);
      this.heartbeatTimer = null;
    }

    for (const unsubscribe of this.busUnsubscribers) {
      unsubscribe();
    }
    this.busUnsubscribers = [];

    const wss = this.wss;
    this.wss = null;
    this.channels.clear();
    wsActiveConnectionsGauge.set(0);

    if (!wss) {
      return;
    }

    for (const client of wss.clients) {
      client.terminate();
    }

    await new Promise<void>((resolve) => {
      wss.close(() => resolve());
    });
  }

  private handleConnection(ws: WebSocket): void {
    this.isAliveMap.set(ws, true);
    wsActiveConnectionsGauge.set(this.wss?.clients.size ?? 0);

    ws.on("pong", () => {
      this.isAliveMap.set(ws, true);
    });

    ws.on("message", (raw) => {
      this.isAliveMap.set(ws, true);
      this.handleMessage(ws, raw);
    });

    ws.on("close", () => {
      this.channels.removeClient(ws);
      this.isAliveMap.delete(ws);
      wsActiveConnectionsGauge.set(this.wss?.clients.size ?? 0);
    });

    ws.on("error", (err) => {
      console.warn("WebSocket client error:", err.message);
    });
  }

  private handleMessage(ws: WebSocket, raw: RawData): void {
    let parsed: unknown;
    try {
      parsed = JSON.parse(rawDataToString(raw));
    } catch {
      sendJson(ws, {
        op: "error",
        code: "INVALID_JSON",
        message: "Message must be valid JSON",
      });
      return;
    }

    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      sendJson(ws, {
        op: "error",
        code: "INVALID_MESSAGE",
        message: "Message payload must be a JSON object",
      });
      return;
    }

    const msg = parsed as { op?: unknown; channel?: unknown };

    switch (msg.op) {
      case "ping": {
        sendJson(ws, { op: "pong" });
        return;
      }

      case "subscribe": {
        const sub = this.channels.subscribe(ws, msg.channel);
        if (!sub.ok) {
          sendJson(ws, { op: "error", code: sub.code, message: sub.message });
          return;
        }

        sendJson(ws, { op: "subscribed", channel: sub.channel });

        const market = this.marketsBySymbol.get(sub.symbol);
        if (!market) {
          return;
        }

        if (sub.prefix === "orderbook") {
          const snapshot = this.getSnapshot(market.id, SNAPSHOT_DEPTH);
          sendJson(ws, {
            channel: sub.channel,
            type: "snapshot",
            sequence: snapshot.lastSequence,
            data: {
              symbol: sub.symbol,
              bids: snapshot.bids,
              asks: snapshot.asks,
              lastSequence: snapshot.lastSequence,
            },
          });
          return;
        }

        if (sub.prefix === "ticker" && market.externalSymbol) {
          const snapshot = this.getTicker(market.externalSymbol);
          if (snapshot) {
            sendJson(ws, {
              channel: sub.channel,
              type: "ticker",
              data: serializeTicker(sub.symbol, snapshot),
            });
          }
        }
        return;
      }

      case "unsubscribe": {
        const unsub = this.channels.unsubscribe(ws, msg.channel);
        if (!unsub.ok) {
          sendJson(ws, { op: "error", code: unsub.code, message: unsub.message });
          return;
        }
        sendJson(ws, { op: "unsubscribed", channel: unsub.channel });
        return;
      }

      default: {
        sendJson(ws, {
          op: "error",
          code: "UNSUPPORTED_OP",
          message: "Supported operations: subscribe, unsubscribe, ping",
        });
      }
    }
  }

  private subscribeToBus(): void {
    this.busUnsubscribers.push(
      this.bus.subscribe("orderbook:changed", (evt) => {
        const symbol = evt.marketSymbol.toUpperCase();
        this.channels.broadcast(`orderbook:${symbol}`, {
          channel: `orderbook:${symbol}`,
          type: "snapshot",
          sequence: evt.snapshot.lastSequence,
          data: {
            symbol,
            bids: evt.snapshot.bids,
            asks: evt.snapshot.asks,
            lastSequence: evt.snapshot.lastSequence,
          },
        });
      }),
    );

    this.busUnsubscribers.push(
      this.bus.subscribe("trade:executed", (evt) => {
        const symbol = evt.marketSymbol.toUpperCase();
        this.channels.broadcast(`trades:${symbol}`, {
          channel: `trades:${symbol}`,
          type: "trade",
          sequence: evt.trade.sequence,
          data: evt.trade,
        });
      }),
    );

    this.busUnsubscribers.push(
      this.bus.subscribe("ticker:updated", (evt) => {
        const marketSymbols = this.externalToMarkets.get(evt.externalSymbol.toUpperCase());
        if (!marketSymbols) {
          return;
        }

        for (const symbol of marketSymbols) {
          this.channels.broadcast(`ticker:${symbol}`, {
            channel: `ticker:${symbol}`,
            type: "ticker",
            data: serializeTicker(symbol, evt.snapshot),
          });
        }
      }),
    );
  }

  private startHeartbeat(): void {
    if (this.heartbeatTimer || this.heartbeatIntervalMs <= 0) {
      return;
    }

    this.heartbeatTimer = setInterval(() => {
      this.runHeartbeatTick();
    }, this.heartbeatIntervalMs);
    this.heartbeatTimer.unref();
  }
}

export const realtimeWsServer = new RealtimeWsServer();

import WebSocket from "ws";
import type { PriceOracle, TickerSnapshot } from "./price-oracle.interface.js";
import { TickerStore, type RawBookTickerInput } from "./ticker.store.js";
import { eventBus } from "../realtime/event-bus.js";

const DEFAULT_SYMBOLS = ["btcusdt", "ethusdt"];
const BINANCE_WS_BASE = "wss://data-stream.binance.vision:443/stream";
const BINANCE_REST_URL = "https://data-api.binance.vision/api/v3/ticker/bookTicker";

const BASE_RECONNECT_MS = 1_000;
const MAX_RECONNECT_MS = 30_000;
const WATCHDOG_SILENCE_MS = 45_000;
const WATCHDOG_INTERVAL_MS = 15_000;
const DEFAULT_TICKER_EMIT_INTERVAL_MS = 500;

interface BinanceBookTickerPayload {
  u?: number;
  s?: string;
  b?: string;
  B?: string;
  a?: string;
  A?: string;
}

interface BinanceRestBookTicker {
  symbol?: string;
  bidPrice?: string;
  bidQty?: string;
  askPrice?: string;
  askQty?: string;
}

export interface BinanceOracleOptions {
  symbols?: string[];
  staleAfterMs?: number;
  watchdogSilenceMs?: number;
  watchdogIntervalMs?: number;
  tickerEmitIntervalMs?: number;
  createSocket?: (url: string) => WebSocket;
  fetchFn?: (input: string, init?: RequestInit) => Promise<Response>;
}

export function parseBinanceStreamPayload(rawText: string): RawBookTickerInput | null {
  try {
    const parsed = JSON.parse(rawText) as { stream?: string; data?: BinanceBookTickerPayload } & BinanceBookTickerPayload;
    const data = parsed.data ?? parsed;

    if (
      typeof data.u !== "number" ||
      typeof data.s !== "string" ||
      typeof data.b !== "string" ||
      typeof data.B !== "string" ||
      typeof data.a !== "string" ||
      typeof data.A !== "string"
    ) {
      return null;
    }

    return {
      symbol: data.s,
      bestBid: data.b,
      bestBidQty: data.B,
      bestAsk: data.a,
      bestAskQty: data.A,
      exchangeUpdateId: data.u,
    };
  } catch {
    return null;
  }
}

export class BinanceOracleClient implements PriceOracle {
  private readonly store: TickerStore;
  private readonly symbols: string[];
  private readonly watchdogSilenceMs: number;
  private readonly watchdogIntervalMs: number;
  private readonly tickerEmitIntervalMs: number;
  private readonly createSocket: (url: string) => WebSocket;
  private readonly fetchFn: (input: string, init?: RequestInit) => Promise<Response>;

  private readonly lastTickerEmitAt = new Map<string, number>();
  private ws: WebSocket | null = null;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private watchdogTimer: ReturnType<typeof setInterval> | null = null;
  private reconnectAttempt = 0;
  private lastActivityAt = 0;
  private stopped = true;

  constructor(options: BinanceOracleOptions = {}) {
    this.symbols = (options.symbols ?? DEFAULT_SYMBOLS).map((s) => s.toLowerCase());
    this.store = new TickerStore(options.staleAfterMs);
    this.watchdogSilenceMs = options.watchdogSilenceMs ?? WATCHDOG_SILENCE_MS;
    this.watchdogIntervalMs = options.watchdogIntervalMs ?? WATCHDOG_INTERVAL_MS;
    this.tickerEmitIntervalMs = options.tickerEmitIntervalMs ?? DEFAULT_TICKER_EMIT_INTERVAL_MS;
    this.createSocket = options.createSocket ?? ((url) => new WebSocket(url));
    this.fetchFn = options.fetchFn ?? fetch;
  }

  start(): void {
    if (!this.stopped) {
      return;
    }

    this.stopped = false;
    void this.bootstrapRestSnapshot();
    this.connect();
    this.startWatchdog();
  }

  async stop(): Promise<void> {
    this.stopped = true;
    this.lastTickerEmitAt.clear();

    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }

    if (this.watchdogTimer) {
      clearInterval(this.watchdogTimer);
      this.watchdogTimer = null;
    }

    if (this.ws) {
      const socket = this.ws;
      this.ws = null;
      socket.removeAllListeners();
      if (socket.readyState === WebSocket.OPEN || socket.readyState === WebSocket.CONNECTING) {
        socket.terminate();
      }
    }
  }

  getTicker(externalSymbol: string): TickerSnapshot | null {
    return this.store.get(externalSymbol);
  }

  ingestRawPayload(rawText: string, nowMs: number = Date.now()): boolean {
    const parsed = parseBinanceStreamPayload(rawText);
    if (!parsed) {
      return false;
    }

    const updated = this.store.upsert(parsed, nowMs);
    if (updated) {
      this.maybePublishTicker(parsed.symbol, nowMs);
    }

    return updated;
  }

  // Non-blocking warm-up so ticker queries have prices immediately before the first WS tick arrives
  async bootstrapRestSnapshot(): Promise<void> {
    try {
      const upperSymbols = this.symbols.map((s) => s.toUpperCase());
      const url = `${BINANCE_REST_URL}?symbols=${encodeURIComponent(JSON.stringify(upperSymbols))}`;
      const res = await this.fetchFn(url, { signal: AbortSignal.timeout(5_000) });
      if (!res.ok) {
        console.warn(`Binance REST bootstrap returned HTTP ${res.status}`);
        return;
      }

      const items = (await res.json()) as BinanceRestBookTicker[];
      if (!Array.isArray(items)) {
        return;
      }

      const now = Date.now();
      for (const item of items) {
        if (item.symbol && item.bidPrice && item.bidQty && item.askPrice && item.askQty) {
          const updated = this.store.upsert(
            {
              symbol: item.symbol,
              bestBid: item.bidPrice,
              bestBidQty: item.bidQty,
              bestAsk: item.askPrice,
              bestAskQty: item.askQty,
              exchangeUpdateId: 0,
            },
            now,
          );
          if (updated) {
            this.maybePublishTicker(item.symbol, now);
          }
        }
      }
    } catch (error) {
      console.warn("Binance REST bootstrap failed (continuing without blocking startup):", error);
    }
  }

  private maybePublishTicker(externalSymbol: string, nowMs: number): void {
    const normalized = externalSymbol.trim().toUpperCase();
    const snapshot = this.store.get(normalized, nowMs);
    if (!snapshot) {
      return;
    }

    const lastEmit = this.lastTickerEmitAt.get(normalized);
    if (lastEmit !== undefined && nowMs - lastEmit < this.tickerEmitIntervalMs) {
      return;
    }

    this.lastTickerEmitAt.set(normalized, nowMs);
    eventBus.publish("ticker:updated", {
      externalSymbol: snapshot.externalSymbol,
      snapshot,
    });
  }

  checkWatchdog(nowMs: number = Date.now()): void {
    if (this.stopped || !this.ws || this.ws.readyState !== WebSocket.OPEN) {
      return;
    }

    if (nowMs - this.lastActivityAt > this.watchdogSilenceMs) {
      console.warn("Binance WebSocket silent past watchdog threshold; terminating to reconnect");
      this.ws.terminate();
    }
  }

  private connect(): void {
    if (this.stopped) {
      return;
    }

    const streams = this.symbols.map((s) => `${s}@bookTicker`).join("/");
    const url = `${BINANCE_WS_BASE}?streams=${streams}`;

    try {
      const socket = this.createSocket(url);
      this.ws = socket;
      this.lastActivityAt = Date.now();

      socket.on("open", () => {
        this.reconnectAttempt = 0;
        this.lastActivityAt = Date.now();
      });

      socket.on("ping", () => {
        this.lastActivityAt = Date.now();
      });

      socket.on("pong", () => {
        this.lastActivityAt = Date.now();
      });

      socket.on("message", (data) => {
        this.lastActivityAt = Date.now();
        this.ingestRawPayload(data.toString());
      });

      socket.on("error", (err) => {
        console.warn("Binance WebSocket error:", err.message);
      });

      socket.on("close", () => {
        if (this.ws === socket) {
          this.ws = null;
        }
        this.scheduleReconnect();
      });
    } catch (error) {
      console.warn("Failed to initialize Binance WebSocket:", error);
      this.scheduleReconnect();
    }
  }

  private scheduleReconnect(): void {
    if (this.stopped || this.reconnectTimer) {
      return;
    }

    const exponential = Math.min(MAX_RECONNECT_MS, BASE_RECONNECT_MS * 2 ** this.reconnectAttempt);
    const jitter = Math.floor(Math.random() * 500);
    this.reconnectAttempt += 1;

    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      this.connect();
    }, exponential + jitter);
    this.reconnectTimer.unref();
  }

  private startWatchdog(): void {
    if (this.watchdogTimer) {
      return;
    }

    this.watchdogTimer = setInterval(() => {
      this.checkWatchdog();
    }, this.watchdogIntervalMs);
    this.watchdogTimer.unref();
  }
}

export const binanceOracle = new BinanceOracleClient();

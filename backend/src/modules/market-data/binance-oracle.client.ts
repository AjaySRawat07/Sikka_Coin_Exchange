import WebSocket from "ws";
import prisma from "../../config/prisma.js";
import { ServiceUnavailableError } from "../../utils/errors.js";
import { binanceOracleStaleSymbolsGauge } from "../../infra/metrics.js";
import { redisCacheGet, redisCacheSet } from "../../infra/redis.js";
import type { MarketDataHealth, PriceOracle, TickerSnapshot } from "./price-oracle.interface.js";
import { TickerStore, type Raw24hStatsInput, type RawBookTickerInput } from "./ticker.store.js";
import { eventBus } from "../realtime/event-bus.js";

export const DEFAULT_ORACLE_SYMBOLS = [
  "btcusdt",
  "ethusdt",
  "solusdt",
  "bnbusdt",
  "xrpusdt",
  "adausdt",
  "dogeusdt",
  "ltcusdt",
];

const BINANCE_WS_BASE = "wss://data-stream.binance.vision:443/stream";
const BINANCE_BOOK_REST_URL = "https://data-api.binance.vision/api/v3/ticker/bookTicker";
const BINANCE_24HR_REST_URL = "https://data-api.binance.vision/api/v3/ticker/24hr";
const BINANCE_KLINES_REST_URL = "https://data-api.binance.vision/api/v3/klines";

const BASE_RECONNECT_MS = 1_000;
const MAX_RECONNECT_MS = 30_000;
const WATCHDOG_SILENCE_MS = 45_000;
const WATCHDOG_INTERVAL_MS = 15_000;
const DEFAULT_TICKER_EMIT_INTERVAL_MS = 500;

export const ALLOWED_CANDLE_INTERVALS = ["1m", "5m", "15m", "1h", "4h", "1d"] as const;
export type CandleInterval = (typeof ALLOWED_CANDLE_INTERVALS)[number];

export interface CandleBar {
  time: number;
  open: string;
  high: string;
  low: string;
  close: string;
  volume: string;
}

interface CachedCandlesEntry {
  bars: CandleBar[];
  expiresAtMs: number;
}

interface BinanceBookTickerPayload {
  e?: string;
  u?: number;
  s?: string;
  b?: string;
  B?: string;
  a?: string;
  A?: string;
}

interface Binance24hTickerPayload {
  e?: string;
  s?: string;
  p?: string;
  P?: string;
  c?: string;
  h?: string;
  l?: string;
  v?: string;
  q?: string;
}

interface BinanceRestBookTicker {
  symbol?: string;
  bidPrice?: string;
  bidQty?: string;
  askPrice?: string;
  askQty?: string;
}

interface BinanceRest24hTicker {
  symbol?: string;
  priceChange?: string;
  priceChangePercent?: string;
  lastPrice?: string;
  highPrice?: string;
  lowPrice?: string;
  volume?: string;
  quoteVolume?: string;
}

export interface BinanceOracleOptions {
  symbols?: string[];
  staleAfterMs?: number;
  watchdogSilenceMs?: number;
  watchdogIntervalMs?: number;
  tickerEmitIntervalMs?: number;
  createSocket?: (url: string) => WebSocket;
  fetchFn?: (input: string, init?: RequestInit) => Promise<Response>;
  loadSymbolsFn?: () => Promise<string[]>;
}

function getCandleCacheTtlMs(interval: CandleInterval): number {
  switch (interval) {
    case "1m":
      return 10_000;
    case "5m":
    case "15m":
    case "1h":
      return 30_000;
    case "4h":
    case "1d":
      return 60_000;
  }
}

export function parseBinanceStreamPayload(rawText: string): RawBookTickerInput | null {
  try {
    const parsed = JSON.parse(rawText) as {
      stream?: string;
      data?: BinanceBookTickerPayload;
    } & BinanceBookTickerPayload;
    const data = parsed.data ?? parsed;

    if (
      data.e === "24hrTicker" ||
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

export function parseBinance24hPayload(rawText: string): Raw24hStatsInput | null {
  try {
    const parsed = JSON.parse(rawText) as {
      stream?: string;
      data?: Binance24hTickerPayload;
    } & Binance24hTickerPayload;
    const data = parsed.data ?? parsed;

    if (
      data.e !== "24hrTicker" ||
      typeof data.s !== "string" ||
      typeof data.c !== "string" ||
      typeof data.p !== "string" ||
      typeof data.P !== "string" ||
      typeof data.h !== "string" ||
      typeof data.l !== "string" ||
      typeof data.v !== "string" ||
      typeof data.q !== "string"
    ) {
      return null;
    }

    return {
      symbol: data.s,
      lastPrice: data.c,
      priceChange: data.p,
      priceChangePercent: data.P,
      highPrice: data.h,
      lowPrice: data.l,
      volume: data.v,
      quoteVolume: data.q,
    };
  } catch {
    return null;
  }
}

export class BinanceOracleClient implements PriceOracle {
  private readonly store: TickerStore;
  private symbols: string[];
  private readonly explicitSymbolsProvided: boolean;
  private readonly watchdogSilenceMs: number;
  private readonly watchdogIntervalMs: number;
  private readonly tickerEmitIntervalMs: number;
  private readonly createSocket: (url: string) => WebSocket;
  private readonly fetchFn: (input: string, init?: RequestInit) => Promise<Response>;
  private readonly loadSymbolsFn: () => Promise<string[]>;

  private readonly lastTickerEmitAt = new Map<string, number>();
  private readonly candlesCache = new Map<string, CachedCandlesEntry>();
  private ws: WebSocket | null = null;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private watchdogTimer: ReturnType<typeof setInterval> | null = null;
  private reconnectAttempt = 0;
  private lastActivityAt = 0;
  private lastRestSyncAt = 0;
  private lastError: string | null = null;
  private stopped = true;

  constructor(options: BinanceOracleOptions = {}) {
    this.explicitSymbolsProvided = Boolean(options.symbols?.length);
    this.symbols = Array.from(
      new Set((options.symbols ?? DEFAULT_ORACLE_SYMBOLS).map((s) => s.trim().toLowerCase()).filter(Boolean)),
    );
    this.store = new TickerStore(options.staleAfterMs);
    this.watchdogSilenceMs = options.watchdogSilenceMs ?? WATCHDOG_SILENCE_MS;
    this.watchdogIntervalMs = options.watchdogIntervalMs ?? WATCHDOG_INTERVAL_MS;
    this.tickerEmitIntervalMs = options.tickerEmitIntervalMs ?? DEFAULT_TICKER_EMIT_INTERVAL_MS;
    this.createSocket = options.createSocket ?? ((url) => new WebSocket(url));
    this.fetchFn = options.fetchFn ?? fetch;
    this.loadSymbolsFn =
      options.loadSymbolsFn ??
      (async () => {
        const rows = await prisma.market.findMany({
          where: { externalSymbol: { not: null }, status: { not: "HALTED" } },
          distinct: ["externalSymbol"],
          select: { externalSymbol: true },
        });
        return rows
          .map((r) => r.externalSymbol?.trim().toLowerCase() ?? "")
          .filter(Boolean);
      });
  }

  async loadConfiguredSymbols(): Promise<string[]> {
    if (this.explicitSymbolsProvided) {
      return [...this.symbols];
    }

    try {
      const dbSymbols = await this.loadSymbolsFn();
      if (dbSymbols.length > 0) {
        this.symbols = Array.from(new Set(dbSymbols.map((s) => s.toLowerCase())));
      }
    } catch (error) {
      console.warn("Failed loading dynamic oracle symbols from DB (using defaults):", error);
    }

    return [...this.symbols];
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

  getHealth(nowMs: number = Date.now()): MarketDataHealth {
    const counts = this.store.getStatsCounts(nowMs);
    binanceOracleStaleSymbolsGauge.set(counts.staleCount);
    return {
      provider: "BINANCE_VISION",
      wsConnected: Boolean(this.ws && this.ws.readyState === WebSocket.OPEN),
      subscribedSymbols: this.symbols.map((s) => s.toUpperCase()),
      freshCount: counts.freshCount,
      staleCount: counts.staleCount,
      lastWsMessageAt: this.lastActivityAt > 0 ? new Date(this.lastActivityAt).toISOString() : null,
      lastRestSyncAt: this.lastRestSyncAt > 0 ? new Date(this.lastRestSyncAt).toISOString() : null,
      lastError: this.lastError,
    };
  }

  async getCandles(
    externalSymbol: string,
    interval: CandleInterval = "1h",
    limit: number = 200,
    nowMs: number = Date.now(),
  ): Promise<CandleBar[]> {
    const normalizedSymbol = externalSymbol.trim().toUpperCase();
    const boundedLimit = Math.max(10, Math.min(500, limit));
    const cacheKey = `${normalizedSymbol}:${interval}:${boundedLimit}`;

    const cached = this.candlesCache.get(cacheKey);
    if (cached && cached.expiresAtMs > nowMs) {
      return cached.bars;
    }

    const redisCached = await redisCacheGet<CandleBar[]>("klines", cacheKey);
    if (redisCached && Array.isArray(redisCached) && redisCached.length > 0) {
      this.candlesCache.set(cacheKey, {
        bars: redisCached,
        expiresAtMs: nowMs + getCandleCacheTtlMs(interval),
      });
      return redisCached;
    }

    const url = `${BINANCE_KLINES_REST_URL}?symbol=${encodeURIComponent(normalizedSymbol)}&interval=${interval}&limit=${boundedLimit}`;

    try {
      const res = await this.fetchFn(url, { signal: AbortSignal.timeout(6_000) });
      if (!res.ok) {
        throw new ServiceUnavailableError(
          `Binance candlestick endpoint returned HTTP ${res.status}`,
        );
      }

      const raw = (await res.json()) as unknown;
      if (!Array.isArray(raw)) {
        throw new ServiceUnavailableError("Unexpected Binance klines payload format");
      }

      const bars: CandleBar[] = [];
      for (const row of raw) {
        if (!Array.isArray(row) || row.length < 6) {
          continue;
        }
        const openTimeMs = Number(row[0]);
        if (!Number.isFinite(openTimeMs) || openTimeMs <= 0) {
          continue;
        }

        bars.push({
          time: Math.floor(openTimeMs / 1000),
          open: String(row[1]),
          high: String(row[2]),
          low: String(row[3]),
          close: String(row[4]),
          volume: String(row[5]),
        });
      }

      const ttlMs = getCandleCacheTtlMs(interval);
      this.candlesCache.set(cacheKey, {
        bars,
        expiresAtMs: nowMs + ttlMs,
      });
      void redisCacheSet("klines", cacheKey, bars, Math.max(15, Math.round(ttlMs / 1000)));

      this.lastRestSyncAt = nowMs;
      this.lastError = null;
      return bars;
    } catch (error) {
      this.lastError = error instanceof Error ? error.message : String(error);
      if (error instanceof ServiceUnavailableError) {
        throw error;
      }
      throw new ServiceUnavailableError(
        `Historical candlestick data unavailable for ${normalizedSymbol}`,
      );
    }
  }

  ingestRawPayload(rawText: string, nowMs: number = Date.now()): boolean {
    const parsed24h = parseBinance24hPayload(rawText);
    if (parsed24h) {
      const updatedStats = this.store.upsert24hStats(parsed24h, nowMs);
      if (updatedStats) {
        this.maybePublishTicker(parsed24h.symbol, nowMs);
      }
      return updatedStats;
    }

    const parsedBook = parseBinanceStreamPayload(rawText);
    if (!parsedBook) {
      return false;
    }

    const updatedBook = this.store.upsert(parsedBook, nowMs);
    if (updatedBook) {
      this.maybePublishTicker(parsedBook.symbol, nowMs);
    }

    return updatedBook;
  }

  // Non-blocking warm-up so ticker queries have prices & 24h stats immediately before the first WS tick arrives
  async bootstrapRestSnapshot(): Promise<void> {
    if (this.symbols.length === 0) {
      return;
    }

    try {
      const upperSymbols = this.symbols.map((s) => s.toUpperCase());
      const encodedSymbols = encodeURIComponent(JSON.stringify(upperSymbols));

      const [bookResult, statsResult] = await Promise.allSettled([
        this.fetchFn(`${BINANCE_BOOK_REST_URL}?symbols=${encodedSymbols}`, {
          signal: AbortSignal.timeout(5_000),
        }),
        this.fetchFn(`${BINANCE_24HR_REST_URL}?symbols=${encodedSymbols}`, {
          signal: AbortSignal.timeout(5_000),
        }),
      ]);

      const now = Date.now();
      let synced = false;

      if (statsResult.status === "fulfilled" && statsResult.value.ok) {
        const statsItems = (await statsResult.value.json()) as BinanceRest24hTicker[];
        if (Array.isArray(statsItems)) {
          for (const item of statsItems) {
            if (
              item.symbol &&
              item.lastPrice &&
              item.priceChange &&
              item.priceChangePercent &&
              item.highPrice &&
              item.lowPrice &&
              item.volume &&
              item.quoteVolume
            ) {
              this.store.upsert24hStats(
                {
                  symbol: item.symbol,
                  lastPrice: item.lastPrice,
                  priceChange: item.priceChange,
                  priceChangePercent: item.priceChangePercent,
                  highPrice: item.highPrice,
                  lowPrice: item.lowPrice,
                  volume: item.volume,
                  quoteVolume: item.quoteVolume,
                },
                now,
              );
            }
          }
          synced = true;
        }
      }

      if (bookResult.status === "fulfilled") {
        if (!bookResult.value.ok) {
          this.lastError = `Binance REST bootstrap returned HTTP ${bookResult.value.status}`;
          console.warn(this.lastError);
          return;
        }

        const items = (await bookResult.value.json()) as BinanceRestBookTicker[];
        if (Array.isArray(items)) {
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
          synced = true;
        }
      } else {
        throw bookResult.reason;
      }

      if (synced) {
        this.lastRestSyncAt = now;
        this.lastError = null;
      }
    } catch (error) {
      this.lastError = error instanceof Error ? error.message : String(error);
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
    if (this.stopped || this.symbols.length === 0) {
      return;
    }

    const streams = this.symbols.flatMap((s) => [`${s}@bookTicker`, `${s}@ticker`]).join("/");
    const url = `${BINANCE_WS_BASE}?streams=${streams}`;

    try {
      const socket = this.createSocket(url);
      this.ws = socket;
      this.lastActivityAt = Date.now();

      socket.on("open", () => {
        this.reconnectAttempt = 0;
        this.lastActivityAt = Date.now();
        this.lastError = null;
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
        this.lastError = err.message;
        console.warn("Binance WebSocket error:", err.message);
      });

      socket.on("close", () => {
        if (this.ws === socket) {
          this.ws = null;
        }
        this.scheduleReconnect();
      });
    } catch (error) {
      this.lastError = error instanceof Error ? error.message : String(error);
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

import { Prisma } from "@prisma/client";
import type { Ticker24hStats, TickerQuote, TickerSnapshot } from "./price-oracle.interface.js";

export interface RawBookTickerInput {
  symbol: string;
  bestBid: string;
  bestBidQty: string;
  bestAsk: string;
  bestAskQty: string;
  exchangeUpdateId: number;
}

export interface Raw24hStatsInput {
  symbol: string;
  lastPrice: string;
  priceChange: string;
  priceChangePercent: string;
  highPrice: string;
  lowPrice: string;
  volume: string;
  quoteVolume: string;
}

const DEFAULT_STALE_MS = 15_000;

export class TickerStore {
  private readonly quotes = new Map<string, TickerQuote>();
  private readonly stats24h = new Map<string, Ticker24hStats>();
  private readonly staleAfterMs: number;

  constructor(staleAfterMs: number = DEFAULT_STALE_MS) {
    this.staleAfterMs = staleAfterMs;
  }

  upsert(raw: RawBookTickerInput, nowMs: number = Date.now()): boolean {
    const externalSymbol = raw.symbol.trim().toUpperCase();
    if (!externalSymbol) {
      return false;
    }

    let bestBid: Prisma.Decimal;
    let bestAsk: Prisma.Decimal;
    let bestBidQty: Prisma.Decimal;
    let bestAskQty: Prisma.Decimal;

    try {
      bestBid = new Prisma.Decimal(raw.bestBid);
      bestAsk = new Prisma.Decimal(raw.bestAsk);
      bestBidQty = new Prisma.Decimal(raw.bestBidQty);
      bestAskQty = new Prisma.Decimal(raw.bestAskQty);
    } catch {
      return false;
    }

    if (
      !bestBid.isFinite() ||
      !bestAsk.isFinite() ||
      bestBid.lte(0) ||
      bestAsk.lte(0) ||
      bestAsk.lt(bestBid) ||
      bestBidQty.lt(0) ||
      bestAskQty.lt(0)
    ) {
      return false;
    }

    const existing = this.quotes.get(externalSymbol);
    // Drop out-of-order packets (u = 0 is reserved for cold-start REST snapshots)
    if (existing && raw.exchangeUpdateId <= existing.exchangeUpdateId) {
      return false;
    }

    const midPrice = bestBid.plus(bestAsk).div(2);
    const spread = bestAsk.minus(bestBid);
    const spreadBps = midPrice.gt(0)
      ? spread.div(midPrice).mul(10_000).toDecimalPlaces(2)
      : new Prisma.Decimal(0);

    this.quotes.set(externalSymbol, {
      externalSymbol,
      bestBid,
      bestAsk,
      bestBidQty,
      bestAskQty,
      midPrice,
      spread,
      spreadBps,
      exchangeUpdateId: raw.exchangeUpdateId,
      receivedAt: nowMs,
    });

    return true;
  }

  upsert24hStats(raw: Raw24hStatsInput, nowMs: number = Date.now()): boolean {
    const externalSymbol = raw.symbol.trim().toUpperCase();
    if (!externalSymbol) {
      return false;
    }

    try {
      const lastPrice = new Prisma.Decimal(raw.lastPrice);
      const priceChange24h = new Prisma.Decimal(raw.priceChange);
      const priceChangePercent24h = new Prisma.Decimal(raw.priceChangePercent);
      const high24h = new Prisma.Decimal(raw.highPrice);
      const low24h = new Prisma.Decimal(raw.lowPrice);
      const volume24h = new Prisma.Decimal(raw.volume);
      const quoteVolume24h = new Prisma.Decimal(raw.quoteVolume);

      if (
        !lastPrice.isFinite() ||
        lastPrice.lte(0) ||
        !priceChangePercent24h.isFinite() ||
        !high24h.isFinite() ||
        !low24h.isFinite()
      ) {
        return false;
      }

      this.stats24h.set(externalSymbol, {
        lastPrice,
        priceChange24h,
        priceChangePercent24h,
        high24h,
        low24h,
        volume24h,
        quoteVolume24h,
        statsUpdatedAt: nowMs,
      });

      return true;
    } catch {
      return false;
    }
  }

  get(externalSymbol: string, nowMs: number = Date.now()): TickerSnapshot | null {
    const key = externalSymbol.trim().toUpperCase();
    const quote = this.quotes.get(key);
    if (!quote) {
      return null;
    }

    const stats = this.stats24h.get(key);

    return {
      ...quote,
      isStale: nowMs - quote.receivedAt > this.staleAfterMs,
      source: "BINANCE_ORACLE",
      ...(stats
        ? {
            lastPrice: stats.lastPrice,
            priceChange24h: stats.priceChange24h,
            priceChangePercent24h: stats.priceChangePercent24h,
            high24h: stats.high24h,
            low24h: stats.low24h,
            volume24h: stats.volume24h,
            quoteVolume24h: stats.quoteVolume24h,
          }
        : {}),
    };
  }

  getStatsCounts(nowMs: number = Date.now()): { freshCount: number; staleCount: number } {
    let freshCount = 0;
    let staleCount = 0;
    for (const quote of this.quotes.values()) {
      if (nowMs - quote.receivedAt > this.staleAfterMs) {
        staleCount += 1;
      } else {
        freshCount += 1;
      }
    }
    return { freshCount, staleCount };
  }
}

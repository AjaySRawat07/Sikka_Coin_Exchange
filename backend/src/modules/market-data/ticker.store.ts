import { Prisma } from "@prisma/client";
import type { TickerQuote, TickerSnapshot } from "./price-oracle.interface.js";

export interface RawBookTickerInput {
  symbol: string;
  bestBid: string;
  bestBidQty: string;
  bestAsk: string;
  bestAskQty: string;
  exchangeUpdateId: number;
}

const DEFAULT_STALE_MS = 15_000;

export class TickerStore {
  private readonly quotes = new Map<string, TickerQuote>();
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

  get(externalSymbol: string, nowMs: number = Date.now()): TickerSnapshot | null {
    const key = externalSymbol.trim().toUpperCase();
    const quote = this.quotes.get(key);
    if (!quote) {
      return null;
    }

    return {
      ...quote,
      isStale: nowMs - quote.receivedAt > this.staleAfterMs,
      source: "BINANCE_ORACLE",
    };
  }
}

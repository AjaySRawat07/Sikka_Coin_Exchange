import type { TickerSnapshot } from "../market-data/price-oracle.interface.js";
import type { SerializedMarketTicker } from "./market.types.js";

export function serializeTicker(
  marketSymbol: string,
  snapshot: TickerSnapshot,
): SerializedMarketTicker {
  return {
    symbol: marketSymbol,
    externalSymbol: snapshot.externalSymbol,
    bestBid: snapshot.bestBid.toFixed(),
    bestAsk: snapshot.bestAsk.toFixed(),
    midPrice: snapshot.midPrice.toFixed(),
    spread: snapshot.spread.toFixed(),
    spreadBps: snapshot.spreadBps.toFixed(),
    lastPrice: snapshot.lastPrice ? snapshot.lastPrice.toFixed() : null,
    priceChange24h: snapshot.priceChange24h ? snapshot.priceChange24h.toFixed() : null,
    priceChangePercent24h: snapshot.priceChangePercent24h
      ? snapshot.priceChangePercent24h.toFixed()
      : null,
    high24h: snapshot.high24h ? snapshot.high24h.toFixed() : null,
    low24h: snapshot.low24h ? snapshot.low24h.toFixed() : null,
    volume24h: snapshot.volume24h ? snapshot.volume24h.toFixed() : null,
    quoteVolume24h: snapshot.quoteVolume24h ? snapshot.quoteVolume24h.toFixed() : null,
    updatedAt: new Date(snapshot.receivedAt).toISOString(),
    isStale: snapshot.isStale,
    source: snapshot.source,
  };
}

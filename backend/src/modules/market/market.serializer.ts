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
    updatedAt: new Date(snapshot.receivedAt).toISOString(),
    isStale: snapshot.isStale,
    source: snapshot.source,
  };
}

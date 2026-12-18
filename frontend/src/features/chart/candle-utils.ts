import type { CandlestickData, HistogramData, UTCTimestamp } from "lightweight-charts";
import type { CandleBarDTO, CandleInterval, PublicTradeDTO, TickerDTO } from "@/types/market";

export type ChartTimeframe = CandleInterval;

const TIMEFRAME_SECONDS: Record<ChartTimeframe, number> = {
  "1m": 60,
  "5m": 300,
  "15m": 900,
  "1h": 3600,
  "4h": 14400,
  "1d": 86400,
};

export interface BuiltCandleSeries {
  candles: CandlestickData<UTCTimestamp>[];
  volumes: HistogramData<UTCTimestamp>[];
}

export function buildCandleSeries(params: {
  historicalCandles?: CandleBarDTO[];
  trades: PublicTradeDTO[];
  ticker: TickerDTO | null;
  timeframe: ChartTimeframe;
}): BuiltCandleSeries {
  const stepSec = TIMEFRAME_SECONDS[params.timeframe];
  const buckets = new Map<
    number,
    { open: number; high: number; low: number; close: number; volume: number }
  >();

  // 1. Seed with genuine exchange historical klines (never fabricate flat history)
  for (const bar of params.historicalCandles ?? []) {
    const open = Number(bar.open);
    const high = Number(bar.high);
    const low = Number(bar.low);
    const close = Number(bar.close);
    const volume = Number(bar.volume);

    if (
      !Number.isFinite(bar.time) ||
      !Number.isFinite(open) ||
      !Number.isFinite(high) ||
      !Number.isFinite(low) ||
      !Number.isFinite(close) ||
      open <= 0 ||
      close <= 0
    ) {
      continue;
    }

    buckets.set(bar.time, {
      open,
      high,
      low,
      close,
      volume: Number.isFinite(volume) && volume >= 0 ? volume : 0,
    });
  }

  // 2. Overlay recent internal trades onto active buckets (oldest -> newest)
  const chronologicalTrades = [...params.trades].reverse();
  for (const trade of chronologicalTrades) {
    const ms = Date.parse(trade.createdAt);
    const price = Number(trade.price);
    const qty = Number(trade.quantity);
    if (!Number.isFinite(ms) || !Number.isFinite(price) || price <= 0) {
      continue;
    }

    const bucketTime = Math.floor(ms / 1000 / stepSec) * stepSec;
    const latestHistTime =
      buckets.size > 0 ? Math.max(...Array.from(buckets.keys())) : 0;

    // Only apply trades inside or newer than the loaded history window
    if (latestHistTime > 0 && bucketTime < latestHistTime - stepSec * 5) {
      continue;
    }

    const existing = buckets.get(bucketTime);
    if (!existing) {
      buckets.set(bucketTime, {
        open: price,
        high: price,
        low: price,
        close: price,
        volume: Number.isFinite(qty) && qty >= 0 ? qty : 0,
      });
    } else {
      existing.high = Math.max(existing.high, price);
      existing.low = Math.min(existing.low, price);
      existing.close = price;
      existing.volume += Number.isFinite(qty) && qty >= 0 ? qty : 0;
    }
  }

  // 3. Merge live Binance oracle midPrice onto the live candle bucket when fresh
  if (params.ticker && !params.ticker.isStale) {
    const mid = Number(params.ticker.midPrice);
    const ms = Date.parse(params.ticker.updatedAt);
    if (Number.isFinite(mid) && mid > 0 && Number.isFinite(ms)) {
      const bucketTime = Math.floor(ms / 1000 / stepSec) * stepSec;
      const existing = buckets.get(bucketTime);
      if (!existing) {
        const sortedExistingTimes = Array.from(buckets.keys()).sort((a, b) => a - b);
        const prevClose =
          sortedExistingTimes.length > 0
            ? buckets.get(sortedExistingTimes[sortedExistingTimes.length - 1]!)!.close
            : mid;
        buckets.set(bucketTime, {
          open: prevClose,
          high: Math.max(prevClose, mid),
          low: Math.min(prevClose, mid),
          close: mid,
          volume: 0,
        });
      } else {
        existing.high = Math.max(existing.high, mid);
        existing.low = Math.min(existing.low, mid);
        existing.close = mid;
      }
    }
  }

  const allTimes = Array.from(buckets.keys()).sort((a, b) => a - b);
  if (allTimes.length === 0) {
    return { candles: [], volumes: [] };
  }

  const candles: CandlestickData<UTCTimestamp>[] = [];
  const volumes: HistogramData<UTCTimestamp>[] = [];

  for (const t of allTimes) {
    const bar = buckets.get(t)!;
    const utcTime = t as UTCTimestamp;
    const isUp = bar.close >= bar.open;

    candles.push({
      time: utcTime,
      open: bar.open,
      high: bar.high,
      low: bar.low,
      close: bar.close,
    });

    volumes.push({
      time: utcTime,
      value: bar.volume,
      color: isUp ? "rgba(16, 185, 129, 0.35)" : "rgba(244, 63, 94, 0.35)",
    });
  }

  return { candles, volumes };
}

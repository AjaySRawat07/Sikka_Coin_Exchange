import { describe, it, expect } from "vitest";
import { buildCandleSeries } from "../candle-utils";

describe("buildCandleSeries", () => {
  it("returns empty series when no historical candles, trades, or fresh ticker exist (never fabricates bars)", () => {
    const res = buildCandleSeries({
      historicalCandles: [],
      trades: [],
      ticker: null,
      timeframe: "15m",
    });
    expect(res.candles).toEqual([]);
    expect(res.volumes).toEqual([]);
  });

  it("builds real OHLCV bars and updates live bucket only when ticker is fresh", () => {
    const hist = [
      {
        time: 1700000100,
        open: "100.00",
        high: "105.00",
        low: "99.00",
        close: "103.50",
        volume: "12.5",
      },
    ];

    const res = buildCandleSeries({
      historicalCandles: hist,
      trades: [],
      ticker: {
        symbol: "SOL_VUSD",
        externalSymbol: "SOLUSDT",
        bestBid: "106.00",
        bestAsk: "106.20",
        midPrice: "106.10",
        spread: "0.20",
        spreadBps: "18.85",
        updatedAt: new Date(1700000150 * 1000).toISOString(),
        isStale: false,
        source: "BINANCE_ORACLE",
      },
      timeframe: "15m",
    });

    expect(res.candles).toHaveLength(1);
    expect(res.candles[0]?.high).toBe(106.1);
    expect(res.candles[0]?.close).toBe(106.1);
  });
});

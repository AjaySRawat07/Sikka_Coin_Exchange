"use client";

import { useMemo, useState } from "react";
import dynamic from "next/dynamic";
import { useQuery } from "@tanstack/react-query";
import { cn } from "cn";
import { Skeleton } from "@/components/ui/skeleton";
import { buildCandleSeries, type ChartTimeframe } from "@/features/chart/candle-utils";
import { useMarketStreamStore } from "@/features/orderbook/market-stream-store";
import { marketApi } from "@/lib/api-client";
import { formatGroupedDecimal, stepDecimals } from "@/lib/decimal";

const DynamicCandlestickChart = dynamic(
  () =>
    import("@/features/chart/candlestick-chart").then(
      (mod) => mod.CandlestickChart,
    ),
  {
    ssr: false,
    loading: () => <Skeleton className="h-full min-h-[380px] w-full rounded-none bg-surface" />,
  },
);

const TIMEFRAMES: ChartTimeframe[] = ["1m", "5m", "15m", "1h", "4h", "1d"];

export function ChartPanel({ symbol }: { symbol: string }) {
  const [timeframe, setTimeframe] = useState<ChartTimeframe>("15m");
  const market = useMarketStreamStore((s) => s.market);
  const ticker = useMarketStreamStore((s) => s.ticker);
  const recentTrades = useMarketStreamStore((s) => s.recentTrades);

  const klinesQuery = useQuery({
    queryKey: ["klines", symbol, timeframe],
    queryFn: () => marketApi.getKlines(symbol, timeframe, 200),
    refetchInterval: 30_000,
    retry: 1,
  });

  const precision = market ? stepDecimals(market.filters.priceFilter.tickSize) : 2;

  const { candles, volumes } = useMemo(
    () =>
      buildCandleSeries({
        historicalCandles: klinesQuery.data?.candles,
        trades: recentTrades,
        ticker,
        timeframe,
      }),
    [klinesQuery.data?.candles, recentTrades, ticker, timeframe],
  );

  const latestBar = candles[candles.length - 1];

  return (
    <div className="flex h-full min-h-[420px] flex-col bg-surface lg:min-h-0">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border px-3 py-2">
        <div className="flex items-center gap-0.5">
          {TIMEFRAMES.map((tf) => (
            <button
              key={tf}
              type="button"
              onClick={() => setTimeframe(tf)}
              className={cn(
                "rounded-md px-2 py-1 font-mono text-[11px] font-medium transition-colors",
                timeframe === tf
                  ? "bg-buy/12 font-semibold text-buy"
                  : "text-muted-foreground hover:text-foreground",
              )}
            >
              {tf}
            </button>
          ))}
        </div>

        {latestBar ? (
          <div className="hidden items-center gap-3 font-mono text-[11px] tabular-nums text-muted-foreground sm:flex">
            <span>
              O <span className="text-foreground">{formatGroupedDecimal(latestBar.open, precision)}</span>
            </span>
            <span>
              H <span className="text-buy">{formatGroupedDecimal(latestBar.high, precision)}</span>
            </span>
            <span>
              L <span className="text-sell">{formatGroupedDecimal(latestBar.low, precision)}</span>
            </span>
            <span>
              C <span className="text-foreground">{formatGroupedDecimal(latestBar.close, precision)}</span>
            </span>
          </div>
        ) : null}
      </div>

      <div className="relative flex-1 min-h-0">
        {klinesQuery.isLoading && candles.length === 0 ? (
          <Skeleton className="h-full min-h-[380px] w-full rounded-none bg-surface" />
        ) : candles.length === 0 ? (
          <div className="flex h-full min-h-[380px] items-center justify-center px-6 text-center text-xs text-muted-foreground">
            {klinesQuery.isError
              ? "Chart history is temporarily unavailable."
              : "Loading market chart..."}
          </div>
        ) : (
          <DynamicCandlestickChart
            datasetKey={`${symbol}:${timeframe}`}
            candles={candles}
            volumes={volumes}
            precision={precision}
          />
        )}
      </div>
    </div>
  );
}

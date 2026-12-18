import { useQueries, useQuery } from "@tanstack/react-query";
import { marketApi } from "@/lib/api-client";
import type { MarketDTO } from "@/types/market";

export function useMarkets() {
  return useQuery({
    queryKey: ["markets"],
    queryFn: async () => {
      const data = await marketApi.getMarkets();
      return data.markets;
    },
    staleTime: 60_000,
  });
}

/**
 * Fetches real 7-day 4h candlestick closes (42 bars) per unique base market symbol
 * with a 5-minute staleTime to power genuine trend sparklines without API spam.
 */
export function useMarketSparklines(markets: MarketDTO[]) {
  const uniqueByBase: MarketDTO[] = [];
  const seen = new Set<string>();
  for (const m of markets) {
    if (!seen.has(m.baseAsset.symbol)) {
      seen.add(m.baseAsset.symbol);
      uniqueByBase.push(m);
    }
  }

  const queries = useQueries({
    queries: uniqueByBase.map((market) => ({
      queryKey: ["sparkline-7d", market.baseAsset.symbol],
      queryFn: async () => {
        const res = await marketApi.getKlines(market.symbol, "4h", 42);
        return res.candles
          .map((c) => Number(c.close))
          .filter((v) => Number.isFinite(v) && v > 0);
      },
      staleTime: 5 * 60_000,
      retry: 0,
    })),
  });

  const sparklinesByBase = new Map<string, number[]>();
  uniqueByBase.forEach((market, idx) => {
    const data = queries[idx]?.data;
    if (data && data.length >= 2) {
      sparklinesByBase.set(market.baseAsset.symbol, data);
    }
  });

  return sparklinesByBase;
}

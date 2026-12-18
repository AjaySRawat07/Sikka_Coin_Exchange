"use client";

import Link from "next/link";
import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { motion } from "motion/react";
import { cn } from "cn";
import { marketApi } from "@/lib/api-client";
import { formatGroupedDecimal, stepDecimals, toDecimal } from "@/lib/decimal";
import type { MarketDTO, TickerDTO } from "@/types/market";

interface TickerCardData {
  symbol: string;
  name: string;
  status: string;
  midPrice: string | null;
  changePct24h: string | null;
  tickDecimals: number;
}

const FALLBACK_CARDS: TickerCardData[] = [
  { symbol: "BTC_VUSD", name: "Bitcoin", status: "TRADING", midPrice: null, changePct24h: null, tickDecimals: 2 },
  { symbol: "ETH_VUSD", name: "Ethereum", status: "TRADING", midPrice: null, changePct24h: null, tickDecimals: 2 },
  { symbol: "SOL_VUSD", name: "Solana", status: "TRADING", midPrice: null, changePct24h: null, tickDecimals: 2 },
  { symbol: "BNB_VUSD", name: "BNB", status: "TRADING", midPrice: null, changePct24h: null, tickDecimals: 2 },
];

export function LiveTickerStrip() {
  const marketsQuery = useQuery({
    queryKey: ["landing-markets"],
    queryFn: async () => {
      const { markets } = await marketApi.getMarkets();
      const demoMarkets = markets.filter((m) => (m.scope ?? "STANDARD") === "DEMO");
      const targetList = demoMarkets.length > 0 ? demoMarkets : markets;

      const details = await Promise.allSettled(
        targetList.map((m) => marketApi.getMarketBySymbol(m.symbol)),
      );
      return details
        .filter(
          (
            res,
          ): res is PromiseFulfilledResult<{
            market: MarketDTO;
            ticker: TickerDTO | null;
          }> => res.status === "fulfilled",
        )
        .map((res) => res.value);
    },
    refetchInterval: 5_000,
    retry: 0,
  });

  const cards = useMemo<TickerCardData[]>(() => {
    const items = marketsQuery.data;
    if (!items || items.length === 0) {
      return FALLBACK_CARDS;
    }

    return items.map(({ market, ticker }) => ({
      symbol: market.symbol,
      name: market.baseAsset.name,
      status: market.status,
      midPrice: ticker?.midPrice ?? null,
      changePct24h: ticker?.priceChangePercent24h ?? null,
      tickDecimals: stepDecimals(market.filters.priceFilter.tickSize),
    }));
  }, [marketsQuery.data]);

  const repeated = [...cards, ...cards];

  return (
    <div className="relative overflow-hidden border-b border-border bg-card/60 py-3">
      <div className="pointer-events-none absolute inset-y-0 left-0 z-10 w-16 bg-gradient-to-r from-background to-transparent" />
      <div className="pointer-events-none absolute inset-y-0 right-0 z-10 w-16 bg-gradient-to-l from-background to-transparent" />

      <motion.div
        animate={{ x: ["0%", "-50%"] }}
        transition={{ duration: 34, repeat: Infinity, ease: "linear" }}
        className="flex w-max items-center gap-3 px-4"
      >
        {repeated.map((card, idx) => {
          const pct = toDecimal(card.changePct24h);
          const isUp = pct ? pct.gte(0) : null;

          return (
            <Link
              key={`${card.symbol}-${idx}`}
              href={`/trade/${card.symbol}`}
              className="surface-panel flex min-w-[228px] items-center justify-between gap-4 px-4 py-2.5 transition-colors hover:border-buy/40"
            >
              <div>
                <p className="font-mono text-xs font-semibold text-foreground">
                  {card.symbol.replace("_", " / ")}
                </p>
                <p className="text-[11px] text-muted-foreground">{card.name}</p>
              </div>
              <div className="text-right font-mono tabular-nums">
                <p className="text-sm font-semibold text-foreground">
                  {card.midPrice
                    ? `$${formatGroupedDecimal(card.midPrice, card.tickDecimals)}`
                    : "--"}
                </p>
                <p
                  className={cn(
                    "text-[11px] font-medium",
                    isUp === null
                      ? "text-muted-foreground"
                      : isUp
                        ? "text-buy"
                        : "text-sell",
                  )}
                >
                  {pct ? `${pct.gt(0) ? "+" : ""}${pct.toFixed(2)}%` : "--"}
                </p>
              </div>
            </Link>
          );
        })}
      </motion.div>
    </div>
  );
}

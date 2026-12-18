"use client";

import { useRouter } from "next/navigation";
import { ChevronDown } from "lucide-react";
import { cn } from "cn";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useMarkets } from "@/features/markets/use-markets";
import { useMarketStreamStore } from "@/features/orderbook/market-stream-store";
import { getAssetVisual } from "@/lib/asset-meta";
import { formatGroupedDecimal, stepDecimals, toDecimal } from "@/lib/decimal";
import { useAccountModeStore } from "@/stores/account-mode-store";

export function MarketHeaderBar({ symbol }: { symbol: string }) {
  const router = useRouter();
  const marketsQuery = useMarkets();
  const mode = useAccountModeStore((s) => s.mode);
  const market = useMarketStreamStore((s) => s.market);
  const ticker = useMarketStreamStore((s) => s.ticker);
  const orderBook = useMarketStreamStore((s) => s.orderBook);

  const tickDecimals = market
    ? stepDecimals(market.filters.priceFilter.tickSize)
    : 2;

  const baseSymbol = market?.baseAsset.symbol ?? symbol.split("_")[0] ?? "BTC";
  const visual = getAssetVisual(baseSymbol);

  const bestAsk = orderBook?.asks[0]?.[0] ?? ticker?.bestAsk ?? null;
  const bestBid = orderBook?.bids[0]?.[0] ?? ticker?.bestBid ?? null;
  const lastPrice = ticker?.midPrice ?? bestAsk ?? bestBid;

  const pctChange = toDecimal(ticker?.priceChangePercent24h);
  const isUp = pctChange ? pctChange.gte(0) : null;

  const markets = marketsQuery.data ?? [];
  const primaryMarkets = markets.filter((m) => (m.scope ?? "STANDARD") === mode);
  const secondaryMarkets = markets.filter((m) => (m.scope ?? "STANDARD") !== mode);

  return (
    <div className="flex h-12 items-center justify-between gap-4 border-b border-border bg-surface px-3 sm:px-4">
      <div className="flex min-w-0 flex-1 items-center gap-4 overflow-x-auto scrollbar-none sm:gap-6">
        {/* Pair Selector Dropdown */}
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <button
              type="button"
              className="flex shrink-0 items-center gap-2 rounded-lg px-1.5 py-1 text-left transition-colors hover:bg-secondary/70 focus:outline-none"
            >
              <span
                className="flex size-6 items-center justify-center rounded-full text-[11px] font-bold"
                style={{ backgroundColor: `${visual.color}22`, color: visual.color }}
              >
                {visual.glyph}
              </span>
              <span className="font-mono text-sm font-bold tracking-tight text-foreground sm:text-base">
                {symbol.replace("_", " / ")}
              </span>
              <ChevronDown className="size-3.5 text-muted-foreground" />
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start" className="max-h-96 w-60 overflow-y-auto">
            <DropdownMenuLabel className="text-[11px] font-medium text-muted-foreground">
              {mode === "DEMO" ? "Demo Markets" : "Spot Markets"}
            </DropdownMenuLabel>
            {primaryMarkets.map((item) => {
              const itemVisual = getAssetVisual(item.baseAsset.symbol);
              return (
                <DropdownMenuItem
                  key={item.id}
                  onClick={() => router.push(`/trade/${item.symbol}`)}
                  className="cursor-pointer justify-between font-mono text-xs"
                >
                  <span className="flex items-center gap-2">
                    <span
                      className="flex size-5 items-center justify-center rounded-full text-[10px] font-bold"
                      style={{
                        backgroundColor: `${itemVisual.color}22`,
                        color: itemVisual.color,
                      }}
                    >
                      {itemVisual.glyph}
                    </span>
                    {item.symbol.replace("_", " / ")}
                  </span>
                  <span className="font-sans text-[11px] text-muted-foreground">
                    {item.baseAsset.name}
                  </span>
                </DropdownMenuItem>
              );
            })}

            {secondaryMarkets.length > 0 ? (
              <>
                <DropdownMenuSeparator />
                <DropdownMenuLabel className="text-[11px] font-medium text-muted-foreground">
                  {mode === "DEMO" ? "Spot Markets" : "Demo Markets"}
                </DropdownMenuLabel>
                {secondaryMarkets.map((item) => (
                  <DropdownMenuItem
                    key={item.id}
                    onClick={() => router.push(`/trade/${item.symbol}`)}
                    className="cursor-pointer justify-between font-mono text-xs text-muted-foreground"
                  >
                    <span>{item.symbol.replace("_", " / ")}</span>
                    <span className="font-sans text-[11px]">{item.baseAsset.name}</span>
                  </DropdownMenuItem>
                ))}
              </>
            ) : null}
          </DropdownMenuContent>
        </DropdownMenu>

        <div className="h-5 w-px shrink-0 bg-border" />

        {/* Live Mid Price */}
        <div className="shrink-0 font-mono tabular-nums">
          <span
            className={cn(
              "text-sm font-bold sm:text-base",
              isUp === null ? "text-foreground" : isUp ? "text-buy" : "text-sell",
            )}
          >
            {formatGroupedDecimal(lastPrice, tickDecimals)}
          </span>
        </div>

        {/* Single Horizontal Stats Row */}
        <div className="flex shrink-0 items-center gap-5 text-xs">
          <div>
            <span className="block text-[10px] text-muted-foreground">24h Change</span>
            <span
              className={cn(
                "font-mono text-xs font-semibold tabular-nums",
                isUp === null
                  ? "text-muted-foreground"
                  : isUp
                    ? "text-buy"
                    : "text-sell",
              )}
            >
              {pctChange
                ? `${pctChange.gt(0) ? "+" : ""}${pctChange.toFixed(2)}%`
                : "--"}
            </span>
          </div>

          <div>
            <span className="block text-[10px] text-muted-foreground">24h High</span>
            <span className="font-mono text-xs tabular-nums text-foreground">
              {ticker?.high24h ? formatGroupedDecimal(ticker.high24h, tickDecimals) : "--"}
            </span>
          </div>

          <div>
            <span className="block text-[10px] text-muted-foreground">24h Low</span>
            <span className="font-mono text-xs tabular-nums text-foreground">
              {ticker?.low24h ? formatGroupedDecimal(ticker.low24h, tickDecimals) : "--"}
            </span>
          </div>

          <div>
            <span className="block text-[10px] text-muted-foreground">Spread</span>
            <span className="font-mono text-xs tabular-nums text-muted-foreground">
              {ticker ? `${ticker.spread} (${ticker.spreadBps} bps)` : "--"}
            </span>
          </div>
        </div>
      </div>

      {market && market.status !== "TRADING" ? (
        <span className="shrink-0 font-mono text-[11px] font-medium text-amber-400">
          {market.status}
        </span>
      ) : null}
    </div>
  );
}

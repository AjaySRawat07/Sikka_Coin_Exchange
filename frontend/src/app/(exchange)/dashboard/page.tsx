"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import Decimal from "decimal.js";
import {
  ArrowRight,
  Eye,
  EyeOff,
  Loader2,
  Search,
  Star,
} from "lucide-react";
import { toast } from "sonner";
import { cn } from "cn";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { BehaviorCoachCard } from "@/features/ai/behavior-coach-card";
import { AuthGuard } from "@/features/auth/auth-guard";
import { SparklineSvg } from "@/features/markets/sparkline-svg";
import { useMarketSparklines, useMarkets } from "@/features/markets/use-markets";
import {
  useScopeValuation,
  useWallets,
  walletQueryKeys,
} from "@/features/wallets/use-wallets";
import { formatApiError, orderApi } from "@/lib/api-client";
import {
  getAssetVisual,
  getDefaultPairForScope,
  maskIfHidden,
} from "@/lib/asset-meta";
import { formatGroupedDecimal, stepDecimals, toDecimal } from "@/lib/decimal";
import { useAccountModeStore } from "@/stores/account-mode-store";

type MarketFilterTab = "all" | "favorites" | "gainers";

function OverviewContent() {
  const router = useRouter();
  const queryClient = useQueryClient();

  const mode = useAccountModeStore((s) => s.mode);
  const toggleMode = useAccountModeStore((s) => s.toggleMode);
  const hideBalances = useAccountModeStore((s) => s.hideBalances);
  const toggleHideBalances = useAccountModeStore((s) => s.toggleHideBalances);
  const favorites = useAccountModeStore((s) => s.favorites);
  const toggleFavorite = useAccountModeStore((s) => s.toggleFavorite);

  const [marketFilter, setMarketFilter] = useState<MarketFilterTab>("all");
  const [searchQuery, setSearchQuery] = useState("");
  const [cancellingOrderId, setCancellingOrderId] = useState<string | null>(null);

  const walletsQuery = useWallets(true);
  const marketsQuery = useMarkets();

  const openOrdersQuery = useQuery({
    queryKey: ["dashboard-open-orders"],
    queryFn: () => orderApi.getOrders(),
    refetchInterval: 10_000,
  });

  const myTradesQuery = useQuery({
    queryKey: ["dashboard-my-trades", mode],
    queryFn: () => orderApi.getMyTrades({ limit: 10, scope: mode }),
    refetchInterval: 10_000,
  });

  const wallets = useMemo(() => walletsQuery.data ?? [], [walletsQuery.data]);
  const markets = useMemo(() => marketsQuery.data ?? [], [marketsQuery.data]);

  const scopedMarkets = useMemo(
    () => markets.filter((m) => (m.scope ?? "STANDARD") === mode),
    [markets, mode],
  );

  const activeVal = useScopeValuation(wallets, markets, mode, true);
  const sparklinesByBase = useMarketSparklines(scopedMarkets);

  const openOrders = useMemo(
    () =>
      (openOrdersQuery.data?.orders ?? []).filter(
        (o) =>
          (o.status === "OPEN" || o.status === "PARTIALLY_FILLED") &&
          (o.marketScope ?? (o.marketSymbol.endsWith("_VUSD") ? "DEMO" : "STANDARD")) === mode,
      ),
    [openOrdersQuery.data, mode],
  );

  const recentTrades = useMemo(
    () =>
      (myTradesQuery.data?.trades ?? []).filter(
        (t) =>
          (t.scope ?? (t.marketSymbol.endsWith("_VUSD") ? "DEMO" : "STANDARD")) === mode,
      ),
    [myTradesQuery.data, mode],
  );

  const filteredMarkets = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    let list = [...scopedMarkets];

    if (marketFilter === "favorites") {
      list = list.filter((m) => favorites.includes(m.symbol));
    } else if (marketFilter === "gainers") {
      list = list
        .filter((m) => {
          const pct = toDecimal(
            activeVal.tickerByAsset.get(m.baseAsset.symbol)?.priceChangePercent24h,
          );
          return pct !== null && pct.gt(0);
        })
        .sort((a, b) => {
          const pa =
            toDecimal(
              activeVal.tickerByAsset.get(a.baseAsset.symbol)?.priceChangePercent24h,
            ) ?? new Decimal(0);
          const pb =
            toDecimal(
              activeVal.tickerByAsset.get(b.baseAsset.symbol)?.priceChangePercent24h,
            ) ?? new Decimal(0);
          return pb.comparedTo(pa);
        });
    }

    if (q) {
      list = list.filter(
        (m) =>
          m.symbol.toLowerCase().includes(q) ||
          m.baseAsset.name.toLowerCase().includes(q),
      );
    }

    return list;
  }, [scopedMarkets, marketFilter, favorites, searchQuery, activeVal.tickerByAsset]);

  async function handleQuickCancel(orderId: string) {
    setCancellingOrderId(orderId);
    try {
      await orderApi.cancelOrder(orderId);
      toast.success("Order cancelled");
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["dashboard-open-orders"] }),
        queryClient.invalidateQueries({ queryKey: walletQueryKeys.wallets }),
      ]);
    } catch (error) {
      toast.error(formatApiError(error, "Unable to cancel order"));
    } finally {
      setCancellingOrderId(null);
    }
  }

  const totalDisplay = activeVal.summary.hasMissingOrStalePrices
    ? "--"
    : maskIfHidden(
        `$${formatGroupedDecimal(activeVal.summary.totalUsd, 2, "0.00")}`,
        hideBalances,
      );

  const availableDisplay = activeVal.summary.hasMissingOrStalePrices
    ? "--"
    : maskIfHidden(
        `$${formatGroupedDecimal(activeVal.summary.availableUsd, 2, "0.00")}`,
        hideBalances,
      );

  const lockedDisplay = activeVal.summary.hasMissingOrStalePrices
    ? "--"
    : maskIfHidden(
        `$${formatGroupedDecimal(activeVal.summary.lockedUsd, 2, "0.00")}`,
        hideBalances,
      );

  return (
    <div className="mx-auto max-w-[1640px] space-y-4 px-3 py-4 sm:px-4">
      {/* Top 4-Column KPI Strip */}
      <div className="grid grid-cols-2 gap-px overflow-hidden rounded-lg border border-border bg-border lg:grid-cols-4">
        <div className="min-w-0 bg-surface p-3.5 sm:p-4">
          <div className="flex items-center justify-between text-[11px] font-medium text-muted-foreground">
            <span>Total Balance</span>
            <button
              type="button"
              onClick={toggleHideBalances}
              aria-label={hideBalances ? "Show balances" : "Hide balances"}
              className="text-muted-foreground hover:text-foreground"
            >
              {hideBalances ? <EyeOff className="size-3.5" /> : <Eye className="size-3.5" />}
            </button>
          </div>
          <p className="mt-1 truncate font-mono text-lg font-bold tabular-nums text-foreground sm:text-2xl">
            {totalDisplay}
          </p>
        </div>

        <div className="min-w-0 bg-surface p-3.5 sm:p-4">
          <span className="text-[11px] font-medium text-muted-foreground">Available</span>
          <p className="mt-1 truncate font-mono text-lg font-bold tabular-nums text-foreground sm:text-2xl">
            {availableDisplay}
          </p>
        </div>

        <div className="min-w-0 bg-surface p-3.5 sm:p-4">
          <span className="text-[11px] font-medium text-muted-foreground">Locked</span>
          <p className="mt-1 truncate font-mono text-lg font-bold tabular-nums text-foreground sm:text-2xl">
            {lockedDisplay}
          </p>
        </div>

        <div className="flex min-w-0 flex-wrap items-center justify-between gap-2 bg-surface p-3.5 sm:p-4">
          <div>
            <span className="text-[11px] font-medium text-muted-foreground">Mode</span>
            <div className="mt-1.5">
              <button
                type="button"
                onClick={() => toggleMode()}
                className={cn(
                  "inline-flex items-center gap-1.5 rounded px-2 py-0.5 font-mono text-xs font-bold",
                  mode === "STANDARD"
                    ? "bg-sky-500/15 text-sky-300"
                    : "bg-buy/15 text-buy",
                )}
              >
                <span className="size-1.5 rounded-full bg-current" />
                {mode === "STANDARD" ? "SPOT" : "DEMO"}
              </button>
            </div>
          </div>

          <Button
            asChild
            size="sm"
            className="h-8 gap-1.5 rounded-md bg-buy px-3 text-xs font-bold text-primary-foreground hover:bg-buy/90"
          >
            <Link href={`/trade/${getDefaultPairForScope(mode)}`}>
              <span>Trade</span>
              <ArrowRight className="size-3.5" />
            </Link>
          </Button>
        </div>
      </div>

      {/* Post-Trade Behavior Coach (Scoped to Active DEMO / STANDARD Mode) */}
      <BehaviorCoachCard />

      {/* Compact Markets Table */}
      <div id="markets" className="surface-panel overflow-hidden rounded-lg">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border px-4 py-2.5">
          <div className="flex items-center gap-1.5">
            {(
              [
                { id: "all", label: "Markets" },
                { id: "favorites", label: "Favorites" },
                { id: "gainers", label: "Top Gainers" },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setMarketFilter(tab.id)}
                className={cn(
                  "rounded-md px-2.5 py-1 text-xs font-semibold transition-colors",
                  marketFilter === tab.id
                    ? "bg-buy/15 text-buy"
                    : "text-muted-foreground hover:text-foreground",
                )}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <div className="relative w-44 sm:w-56">
            <Search className="pointer-events-none absolute left-2.5 top-2 size-3.5 text-muted-foreground" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Filter pair..."
              className="h-7 w-full rounded-md border border-border bg-secondary/60 pl-8 pr-2.5 text-xs text-foreground placeholder:text-muted-foreground focus:border-buy/50 focus:outline-none"
            />
          </div>
        </div>

        {marketsQuery.isLoading ? (
          <div className="p-4">
            <Skeleton className="h-48 w-full rounded-md bg-secondary/60" />
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-border text-[10px] font-medium uppercase tracking-wider text-muted-foreground">
                  <th className="px-4 py-2.5">Pair</th>
                  <th className="px-4 py-2.5 text-right">Price</th>
                  <th className="px-4 py-2.5 text-right">24h</th>
                  <th className="hidden px-4 py-2.5 text-right md:table-cell">24h High / Low</th>
                  <th className="hidden px-4 py-2.5 text-right sm:table-cell">7d</th>
                  <th className="px-4 py-2.5 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border font-mono tabular-nums">
                {filteredMarkets.map((market) => {
                  const base = market.baseAsset.symbol;
                  const visual = getAssetVisual(base);
                  const ticker = activeVal.tickerByAsset.get(base);
                  const prec = stepDecimals(market.filters.priceFilter.tickSize);
                  const pct = toDecimal(ticker?.priceChangePercent24h);
                  const isUp = pct ? pct.gte(0) : true;
                  const isFav = favorites.includes(market.symbol);
                  const sparkPoints = sparklinesByBase.get(base) ?? [];

                  return (
                    <tr
                      key={market.id}
                      onClick={() => router.push(`/trade/${market.symbol}`)}
                      className="cursor-pointer transition-colors hover:bg-secondary/40"
                    >
                      <td className="px-4 py-2.5">
                        <div className="flex items-center gap-2.5">
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              toggleFavorite(market.symbol);
                            }}
                            aria-label={`Favorite ${market.symbol}`}
                            className="text-muted-foreground hover:text-amber-400"
                          >
                            <Star
                              className={cn(
                                "size-3.5",
                                isFav && "fill-amber-400 text-amber-400",
                              )}
                            />
                          </button>
                          <span
                            className="flex size-6 items-center justify-center rounded-full font-sans text-[11px] font-bold"
                            style={{ backgroundColor: `${visual.color}22`, color: visual.color }}
                          >
                            {visual.glyph}
                          </span>
                          <span className="font-semibold text-foreground">
                            {market.symbol.replace("_", " / ")}
                          </span>
                        </div>
                      </td>
                      <td className="px-4 py-2.5 text-right font-semibold text-foreground">
                        {ticker?.midPrice
                          ? `$${formatGroupedDecimal(ticker.midPrice, prec)}`
                          : "--"}
                      </td>
                      <td className="px-4 py-2.5 text-right">
                        <span
                          className={cn(
                            "rounded px-1.5 py-0.5 text-[11px] font-semibold",
                            pct === null
                              ? "text-muted-foreground"
                              : isUp
                                ? "bg-buy/12 text-buy"
                                : "bg-sell/12 text-sell",
                          )}
                        >
                          {pct ? `${pct.gt(0) ? "+" : ""}${pct.toFixed(2)}%` : "--"}
                        </span>
                      </td>
                      <td className="hidden px-4 py-2.5 text-right text-muted-foreground md:table-cell">
                        {ticker?.high24h && ticker?.low24h
                          ? `${formatGroupedDecimal(ticker.high24h, prec)} / ${formatGroupedDecimal(ticker.low24h, prec)}`
                          : "--"}
                      </td>
                      <td className="hidden px-4 py-2.5 text-right sm:table-cell">
                        <div className="inline-flex justify-end">
                          <SparklineSvg points={sparkPoints} isPositive={isUp} />
                        </div>
                      </td>
                      <td className="px-4 py-2.5 text-right">
                        <span className="rounded border border-border bg-secondary/70 px-2.5 py-1 font-sans text-[11px] font-semibold text-foreground hover:border-buy/50 hover:text-buy">
                          Trade
                        </span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Open Orders & Scoped Recent Fills */}
      <div className="grid gap-4 lg:grid-cols-2">
        <div className="surface-panel overflow-hidden rounded-lg">
          <div className="border-b border-border px-4 py-2.5 text-xs font-semibold text-foreground">
            Open Orders ({openOrders.length})
          </div>
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-border text-[10px] uppercase text-muted-foreground">
                  <th className="px-4 py-2">Pair</th>
                  <th className="px-4 py-2">Side</th>
                  <th className="px-4 py-2 text-right">Price</th>
                  <th className="px-4 py-2 text-right">Qty</th>
                  <th className="px-4 py-2 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border font-mono tabular-nums">
                {openOrders.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="py-8 text-center font-sans text-muted-foreground">
                      No open orders.
                    </td>
                  </tr>
                ) : (
                  openOrders.slice(0, 8).map((order) => (
                    <tr key={order.id} className="hover:bg-secondary/40">
                      <td className="px-4 py-2 font-semibold text-foreground">
                        {order.marketSymbol.replace("_", " / ")}
                      </td>
                      <td
                        className={cn(
                          "px-4 py-2 font-semibold",
                          order.side === "BUY" ? "text-buy" : "text-sell",
                        )}
                      >
                        {order.side}
                      </td>
                      <td className="px-4 py-2 text-right">{order.price}</td>
                      <td className="px-4 py-2 text-right">{order.quantity}</td>
                      <td className="px-4 py-2 text-right">
                        <button
                          type="button"
                          disabled={cancellingOrderId === order.id}
                          onClick={() => void handleQuickCancel(order.id)}
                          className="inline-flex items-center gap-1 rounded bg-sell/12 px-2 py-0.5 font-sans text-[11px] font-semibold text-sell hover:bg-sell/20"
                        >
                          {cancellingOrderId === order.id ? (
                            <Loader2 className="size-3 animate-spin" />
                          ) : null}
                          Cancel
                        </button>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>

        <div className="surface-panel overflow-hidden rounded-lg">
          <div className="border-b border-border px-4 py-2.5 text-xs font-semibold text-foreground">
            Recent Fills ({recentTrades.length})
          </div>
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-border text-[10px] uppercase text-muted-foreground">
                  <th className="px-4 py-2">Pair</th>
                  <th className="px-4 py-2">Side</th>
                  <th className="px-4 py-2 text-right">Price</th>
                  <th className="px-4 py-2 text-right">Qty</th>
                  <th className="px-4 py-2 text-right">Time</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border font-mono tabular-nums">
                {recentTrades.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="py-8 text-center font-sans text-muted-foreground">
                      No recent fills.
                    </td>
                  </tr>
                ) : (
                  recentTrades.slice(0, 8).map((trade) => (
                    <tr key={trade.id} className="hover:bg-secondary/40">
                      <td className="px-4 py-2 font-semibold text-foreground">
                        {trade.marketSymbol.replace("_", " / ")}
                      </td>
                      <td
                        className={cn(
                          "px-4 py-2 font-semibold",
                          trade.side === "BUY" ? "text-buy" : "text-sell",
                        )}
                      >
                        {trade.side}
                      </td>
                      <td className="px-4 py-2 text-right">{trade.price}</td>
                      <td className="px-4 py-2 text-right">{trade.quantity}</td>
                      <td className="px-4 py-2 text-right text-muted-foreground">
                        {new Date(trade.createdAt).toLocaleTimeString([], {
                          hour12: false,
                          hour: "2-digit",
                          minute: "2-digit",
                        })}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </div>
  );
}

export default function DashboardPage() {
  return (
    <AuthGuard>
      <OverviewContent />
    </AuthGuard>
  );
}

"use client";

import { useMemo, useState } from "react";
import Decimal from "decimal.js";
import { cn } from "cn";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { useAuthStore } from "@/features/auth/auth-store";
import { GuidedCoachPopup, PulseDot } from "@/features/onboarding/pulse-beacon";
import { useMarketStreamStore } from "@/features/orderbook/market-stream-store";
import { RecentTradesPanel } from "@/features/orderbook/recent-trades-panel";
import { formatGroupedDecimal, stepDecimals } from "@/lib/decimal";
import { useOnboardingStore } from "@/stores/onboarding-store";
import type { PriceLevelTuple } from "@/types/market";

interface DepthLevelRow {
  priceKey: string;
  price: Decimal;
  qty: Decimal;
  cumulativeQty: Decimal;
  depthPct: number;
}

const MAX_ROWS_PER_SIDE = 9;

function groupOrderLevels(
  levels: PriceLevelTuple[],
  groupSize: Decimal,
  side: "BUY" | "SELL",
): DepthLevelRow[] {
  const map = new Map<string, { price: Decimal; qty: Decimal }>();

  for (const [priceStr, qtyStr] of levels) {
    const rawPrice = new Decimal(priceStr);
    const qty = new Decimal(qtyStr);
    if (qty.lte(0)) continue;

    const bucket =
      side === "BUY"
        ? rawPrice.div(groupSize).floor().mul(groupSize)
        : rawPrice.div(groupSize).ceil().mul(groupSize);

    const key = bucket.toFixed();
    const prev = map.get(key);
    if (prev) {
      prev.qty = prev.qty.plus(qty);
    } else {
      map.set(key, { price: bucket, qty });
    }
  }

  const sorted = Array.from(map.entries())
    .sort(([, a], [, b]) =>
      side === "BUY" ? b.price.cmp(a.price) : a.price.cmp(b.price),
    )
    .slice(0, MAX_ROWS_PER_SIDE);

  let cumulative = new Decimal(0);
  const rows = sorted.map(([priceKey, item]) => {
    cumulative = cumulative.plus(item.qty);
    return {
      priceKey,
      price: item.price,
      qty: item.qty,
      cumulativeQty: cumulative,
      depthPct: 0,
    };
  });

  const maxCum = rows[rows.length - 1]?.cumulativeQty;
  if (maxCum && maxCum.gt(0)) {
    for (const row of rows) {
      row.depthPct = Math.min(100, row.cumulativeQty.div(maxCum).mul(100).toNumber());
    }
  }

  return rows;
}

export function OrderBookPanel({
  onSelectPrice,
  controlledTab,
  hideHeaderTabs = false,
}: {
  onSelectPrice: (price: string) => void;
  controlledTab?: "book" | "trades";
  hideHeaderTabs?: boolean;
}) {
  const [internalTab, setInternalTab] = useState<"book" | "trades">("book");
  const activeTab = controlledTab ?? internalTab;

  const isAuthenticated = useAuthStore((s) => s.isAuthenticated);
  const onboardingHydrated = useOnboardingStore((s) => s.hydrated);
  const onboardingStep = useOnboardingStore((s) => s.step);
  const advanceFrom = useOnboardingStore((s) => s.advanceFrom);
  const nextStep = useOnboardingStore((s) => s.nextStep);
  const dismissTour = useOnboardingStore((s) => s.dismissTour);

  const market = useMarketStreamStore((s) => s.market);
  const orderBook = useMarketStreamStore((s) => s.orderBook);
  const ticker = useMarketStreamStore((s) => s.ticker);

  const baseTick = market?.filters.priceFilter.tickSize ?? "0.01";
  const tickChoices = useMemo(() => {
    const tick = new Decimal(baseTick);
    return [
      tick.toFixed(),
      tick.mul(10).toFixed(),
      tick.mul(100).toFixed(),
      tick.mul(1000).toFixed(),
    ];
  }, [baseTick]);

  const [selectedTickOverride, setSelectedTickOverride] = useState<string | null>(null);
  const activeGroupSize = useMemo(() => {
    if (selectedTickOverride && tickChoices.includes(selectedTickOverride)) {
      return selectedTickOverride;
    }
    return tickChoices[0]!;
  }, [selectedTickOverride, tickChoices]);

  const groupDecimals = stepDecimals(activeGroupSize);
  const qtyDecimals = Math.min(
    4,
    market ? stepDecimals(market.filters.lotSize.stepSize) : 4,
  );

  const { askRows, bidRows, spreadPctLabel } = useMemo(() => {
    const step = new Decimal(activeGroupSize);
    const asksAsc = groupOrderLevels(orderBook?.asks ?? [], step, "SELL");
    const bidsDesc = groupOrderLevels(orderBook?.bids ?? [], step, "BUY");

    const bestAsk = asksAsc[0]?.price;
    const bestBid = bidsDesc[0]?.price;
    let spreadPctStr = "--";
    if (bestAsk && bestBid && bestAsk.gte(bestBid)) {
      const diff = bestAsk.minus(bestBid);
      const mid = bestAsk.plus(bestBid).div(2);
      if (mid.gt(0)) {
        spreadPctStr = `${diff.div(mid).mul(100).toFixed(2)}%`;
      }
    }

    return {
      askRows: [...asksAsc].reverse(),
      bidRows: bidsDesc,
      spreadPctLabel: spreadPctStr,
    };
  }, [orderBook, activeGroupSize]);

  function handlePickPrice(nextPrice: string) {
    onSelectPrice(nextPrice);
    advanceFrom("pick_price");
  }

  const showPickPriceCoach =
    onboardingHydrated && !isAuthenticated && onboardingStep === "pick_price";

  return (
    <div className="relative flex h-full min-h-[420px] flex-col overflow-visible bg-surface lg:min-h-0">
      {!hideHeaderTabs ? (
        <div className="relative flex items-center justify-between border-b border-border px-3 py-2">
          <div className="flex items-center gap-4 text-xs font-semibold">
            <button
              type="button"
              onClick={() => setInternalTab("book")}
              className={cn(
                "inline-flex items-center gap-1.5 pb-1.5 -mb-2 border-b-2 transition-colors",
                activeTab === "book"
                  ? "border-buy text-foreground"
                  : "border-transparent text-muted-foreground hover:text-foreground",
              )}
            >
              <span>Order Book</span>
              {showPickPriceCoach ? <PulseDot /> : null}
            </button>
            <button
              type="button"
              onClick={() => setInternalTab("trades")}
              className={cn(
                "pb-1.5 -mb-2 border-b-2 transition-colors",
                activeTab === "trades"
                  ? "border-buy text-foreground"
                  : "border-transparent text-muted-foreground hover:text-foreground",
              )}
            >
              Trades
            </button>
          </div>

          {activeTab === "book" ? (
            <Select
              value={activeGroupSize}
              onValueChange={(value) => setSelectedTickOverride(value)}
            >
              <SelectTrigger
                size="sm"
                className="h-6 w-[70px] border-border bg-secondary/50 px-2 font-mono text-[10px]"
              >
                <SelectValue />
              </SelectTrigger>
              <SelectContent position="popper" align="end">
                {tickChoices.map((choice) => (
                  <SelectItem key={choice} value={choice} className="font-mono text-xs">
                    {choice}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          ) : null}

          {showPickPriceCoach ? (
            <GuidedCoachPopup
              stepLabel="Step 1 / 3"
              title="Tap any live price"
              caption="Click a bid or ask row to prefill your order."
              align="left"
              onNext={nextStep}
              onDismiss={dismissTour}
              className="absolute"
            />
          ) : null}
        </div>
      ) : null}

      {activeTab === "book" ? (
        <div className="flex flex-1 min-h-0 flex-col overflow-hidden">
          <div className="grid grid-cols-3 border-b border-border px-3 py-1.5 text-[10px] font-medium uppercase tracking-wider text-muted-foreground">
            <span>Price</span>
            <span className="text-right">Size</span>
            <span className="text-right">Sum</span>
          </div>

          <div className="flex flex-1 min-h-0 flex-col justify-center overflow-hidden">
            <div className="flex flex-1 min-h-0 flex-col justify-end overflow-hidden py-1">
              {askRows.length === 0 ? (
                <div className="py-4 text-center font-mono text-[11px] text-muted-foreground">
                  No asks
                </div>
              ) : (
                askRows.map((row) => (
                  <button
                    key={`ask-${row.priceKey}`}
                    type="button"
                    onClick={() => handlePickPrice(row.price.toFixed(groupDecimals))}
                    className="relative grid w-full grid-cols-3 items-center px-3 py-[3.5px] text-left font-mono text-[11px] tabular-nums transition-colors hover:bg-secondary/60"
                  >
                    <span
                      aria-hidden
                      className="pointer-events-none absolute inset-y-0 right-0 bg-sell-depth"
                      style={{ width: `${row.depthPct}%` }}
                    />
                    <span className="relative z-10 font-medium text-sell">
                      {formatGroupedDecimal(row.price, groupDecimals)}
                    </span>
                    <span className="relative z-10 text-right text-foreground">
                      {row.qty.toFixed(qtyDecimals)}
                    </span>
                    <span className="relative z-10 text-right text-muted-foreground">
                      {row.cumulativeQty.toFixed(qtyDecimals)}
                    </span>
                  </button>
                ))
              )}
            </div>

            <div className="flex items-center justify-between border-y border-border bg-secondary/50 px-3 py-1.5 font-mono tabular-nums">
              <span className="text-sm font-bold text-buy">
                {ticker ? formatGroupedDecimal(ticker.midPrice, groupDecimals) : "--"}
              </span>
              <span className="text-[10px] text-muted-foreground">
                Spread {spreadPctLabel}
              </span>
            </div>

            <div className="flex flex-1 min-h-0 flex-col justify-start overflow-hidden py-1">
              {bidRows.length === 0 ? (
                <div className="py-4 text-center font-mono text-[11px] text-muted-foreground">
                  No bids
                </div>
              ) : (
                bidRows.map((row) => (
                  <button
                    key={`bid-${row.priceKey}`}
                    type="button"
                    onClick={() => handlePickPrice(row.price.toFixed(groupDecimals))}
                    className="relative grid w-full grid-cols-3 items-center px-3 py-[3.5px] text-left font-mono text-[11px] tabular-nums transition-colors hover:bg-secondary/60"
                  >
                    <span
                      aria-hidden
                      className="pointer-events-none absolute inset-y-0 right-0 bg-buy-depth"
                      style={{ width: `${row.depthPct}%` }}
                    />
                    <span className="relative z-10 font-medium text-buy">
                      {formatGroupedDecimal(row.price, groupDecimals)}
                    </span>
                    <span className="relative z-10 text-right text-foreground">
                      {row.qty.toFixed(qtyDecimals)}
                    </span>
                    <span className="relative z-10 text-right text-muted-foreground">
                      {row.cumulativeQty.toFixed(qtyDecimals)}
                    </span>
                  </button>
                ))
              )}
            </div>
          </div>
        </div>
      ) : (
        <div className="flex-1 min-h-0 overflow-hidden">
          <RecentTradesPanel onSelectPrice={handlePickPrice} />
        </div>
      )}
    </div>
  );
}

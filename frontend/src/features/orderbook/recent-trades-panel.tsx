"use client";

import Decimal from "decimal.js";
import { cn } from "cn";
import { useMarketStreamStore } from "@/features/orderbook/market-stream-store";
import { formatGroupedDecimal, stepDecimals } from "@/lib/decimal";

export function RecentTradesPanel({
  onSelectPrice,
}: {
  onSelectPrice: (price: string) => void;
}) {
  const market = useMarketStreamStore((s) => s.market);
  const recentTrades = useMarketStreamStore((s) => s.recentTrades);

  const priceDecimals = market
    ? stepDecimals(market.filters.priceFilter.tickSize)
    : 2;
  const qtyDecimals = Math.min(
    4,
    market ? stepDecimals(market.filters.lotSize.stepSize) : 4,
  );

  return (
    <div className="flex h-full flex-col">
      <div className="grid grid-cols-3 border-b border-border px-3 py-1.5 text-[10px] font-medium uppercase tracking-wider text-muted-foreground">
        <span>Price</span>
        <span className="text-right">Size</span>
        <span className="text-right">Time</span>
      </div>

      <div className="flex-1 overflow-y-auto">
        {recentTrades.length === 0 ? (
          <div className="flex h-44 items-center justify-center text-xs text-muted-foreground">
            Waiting for prints...
          </div>
        ) : (
          recentTrades.map((trade) => {
            const isBuy = trade.takerSide === "BUY";
            const timeLabel = new Date(trade.createdAt).toLocaleTimeString([], {
              hour12: false,
              hour: "2-digit",
              minute: "2-digit",
              second: "2-digit",
            });

            return (
              <button
                key={trade.id}
                type="button"
                onClick={() =>
                  onSelectPrice(new Decimal(trade.price).toFixed(priceDecimals))
                }
                className="grid w-full grid-cols-3 items-center px-3 py-1 text-left font-mono text-[11px] tabular-nums transition-colors hover:bg-secondary/60"
              >
                <span className={cn("font-medium", isBuy ? "text-buy" : "text-sell")}>
                  {formatGroupedDecimal(trade.price, priceDecimals)}
                </span>
                <span className="text-right text-foreground">
                  {new Decimal(trade.quantity).toFixed(qtyDecimals)}
                </span>
                <span className="text-right text-muted-foreground">{timeLabel}</span>
              </button>
            );
          })
        )}
      </div>
    </div>
  );
}

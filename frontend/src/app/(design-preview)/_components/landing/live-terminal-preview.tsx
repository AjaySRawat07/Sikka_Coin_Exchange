"use client";

import { useMemo } from "react";
import { formatGroupedDecimal } from "@/lib/decimal";
import {
  MOCK_MARKETS,
  buildBook,
  buildMockCandles,
  midAtTick,
  tickDirection,
  toBookRows,
} from "../../_lib/mock-data";
import {
  PREVIEW_DIRECTIONS,
  type PreviewDirectionId,
  type PreviewMode,
  type PreviewTheme,
} from "../../_lib/preview-config";
import { useAutoTick } from "../../_lib/preview-hooks";
import { PreviewCandlestickChart } from "../preview-candlestick-chart";
import { DepthRow, PriceCell } from "../primitives/ui-primitives";

/**
 * Live, non-interactive mini terminal built from the same chart & depth primitives.
 * Ambient ticks run ONLY on the landing page and stop under prefers-reduced-motion.
 */
export function LiveTerminalPreview({
  dir,
  theme,
  mode,
  variant,
}: {
  dir: PreviewDirectionId;
  theme: PreviewTheme;
  mode: PreviewMode;
  variant: "full" | "split";
}) {
  const tickSeq = useAutoTick(true, 2600);
  const market = MOCK_MARKETS[0]!;
  const quote = mode === "DEMO" ? "VUSD" : "USDT";
  const palette = PREVIEW_DIRECTIONS[dir].chart[theme];

  const midDec = midAtTick(market, tickSeq);
  const midText = formatGroupedDecimal(midDec, market.tickDecimals);
  const tDir = tickDirection(market, tickSeq);

  const { asks, bids } = useMemo(() => buildBook(market, midDec, 6), [market, midDec]);
  const askRows = useMemo(
    () => toBookRows(asks.slice(0, variant === "full" ? 6 : 5), market, "lp-a").reverse(),
    [asks, market, variant],
  );
  const bidRows = useMemo(
    () => toBookRows(bids.slice(0, variant === "full" ? 6 : 5), market, "lp-b"),
    [bids, market, variant],
  );

  const { candles, volumes } = useMemo(
    () => buildMockCandles("15m", palette.upVol, palette.downVol, market, midDec.toNumber()),
    [palette.upVol, palette.downVol, market, midDec],
  );

  if (variant === "split") {
    /* Direction B: Floating live Book + live Ticket card pair */
    return (
      <div
        aria-label="Live order book and ticket preview"
        className="pointer-events-none grid select-none grid-cols-1 gap-3 sm:grid-cols-[1.1fr_0.9fr]"
      >
        <div className="dp-radius overflow-hidden border border-border bg-surface">
          <div className="flex items-center justify-between border-b border-border px-3 py-2">
            <span className="dp-mono text-[12px] font-semibold text-foreground">
              BTC / {quote}
            </span>
            <PriceCell
              value={market.changePct24h}
              delta={`${market.changePct24h}%`}
              direction="up"
              size="sm"
            />
          </div>
          <div className="py-1">
            {askRows.map((row) => (
              <DepthRow key={row.key} row={row} side="ask" showSum={false} />
            ))}
            <div className="dp-mono my-1 flex items-center justify-between border-y border-border bg-elevated px-3 py-1.5">
              <PriceCell value={midText} direction={tDir} size="md" flashKey={tickSeq} />
              <span className="text-[11px] text-muted-foreground">0.16 bps</span>
            </div>
            {bidRows.map((row) => (
              <DepthRow key={row.key} row={row} side="bid" showSum={false} />
            ))}
          </div>
        </div>

        <div className="dp-radius flex flex-col justify-between gap-3 border border-border bg-surface p-3.5">
          <div className="space-y-2.5">
            <div className="dp-radius grid grid-cols-2 border border-border bg-elevated p-0.5 text-center text-[12px] font-semibold">
              <span className="dp-radius-sm bg-buy py-1.5 text-[var(--buy-foreground)]">
                Buy
              </span>
              <span className="py-1.5 text-muted-foreground">Sell</span>
            </div>

            <div className="space-y-1">
              <span className="text-[11px] text-muted-foreground">Price</span>
              <div className="dp-mono dp-radius flex h-9 items-center justify-between border border-input bg-elevated px-2.5 text-[12px]">
                <span className="font-medium text-foreground">{midText}</span>
                <span className="text-[11px] text-muted-foreground">{quote}</span>
              </div>
            </div>

            <div className="space-y-1">
              <span className="text-[11px] text-muted-foreground">Amount</span>
              <div className="dp-mono dp-radius flex h-9 items-center justify-between border border-input bg-elevated px-2.5 text-[12px]">
                <span className="font-medium text-foreground">0.2500</span>
                <span className="text-[11px] text-muted-foreground">BTC</span>
              </div>
            </div>

            <div className="grid grid-cols-4 gap-1 text-center dp-mono text-[11px]">
              {["25%", "50%", "75%", "100%"].map((p, idx) => (
                <span
                  key={p}
                  className={
                    idx === 0
                      ? "dp-radius-sm border border-primary bg-[var(--dp-brand-tint)] py-1 font-semibold text-primary"
                      : "dp-radius-sm border border-border bg-elevated py-1 text-muted-foreground"
                  }
                >
                  {p}
                </span>
              ))}
            </div>
          </div>

          <div className="space-y-2 border-t border-border pt-2.5">
            <div className="dp-mono flex items-center justify-between text-[12px]">
              <span className="font-sans text-muted-foreground">Cost</span>
              <span className="font-semibold text-foreground">23,570.12 {quote}</span>
            </div>
            <div className="dp-radius flex h-10 items-center justify-center bg-buy text-[12px] font-semibold text-[var(--buy-foreground)]">
              Buy BTC
            </div>
          </div>
        </div>
      </div>
    );
  }

  /* Direction A: Full-width scaled live terminal desk preview */
  return (
    <div
      aria-label="Live trading terminal preview"
      className="dp-radius pointer-events-none select-none overflow-hidden border border-border bg-surface shadow-sm"
    >
      {/* Mini terminal header */}
      <div className="flex items-center justify-between border-b border-border bg-surface px-3 py-2">
        <div className="flex items-center gap-3">
          <span className="dp-mono text-[12px] font-semibold text-foreground">
            BTC / {quote}
          </span>
          <PriceCell value={midText} direction={tDir} size="md" flashKey={tickSeq} />
          <PriceCell
            value={market.changePct24h}
            delta={`${market.changePct24h}%`}
            direction="up"
            size="sm"
          />
        </div>
        <span className="dp-mono hidden text-[11px] text-muted-foreground sm:inline">
          15m · 0.16 bps
        </span>
      </div>

      {/* 3-Column Mini Desk: Chart | Live Book | Compact Ticket */}
      <div className="grid grid-cols-1 gap-px bg-border md:grid-cols-[minmax(0,1fr)_220px] lg:grid-cols-[minmax(0,1fr)_236px_228px]">
        <div className="h-[296px] bg-surface">
          <PreviewCandlestickChart
            datasetKey={`landing-${dir}-${theme}`}
            candles={candles}
            volumes={volumes}
            precision={market.tickDecimals}
            palette={palette}
          />
        </div>

        <div className="hidden h-[296px] flex-col justify-between bg-surface py-1 md:flex">
          <div className="grid grid-cols-3 border-b border-border px-3 pb-1 text-[11px] text-muted-foreground">
            <span>Price</span>
            <span className="text-right">Size</span>
            <span className="text-right">Sum</span>
          </div>
          <div className="flex flex-1 flex-col justify-center">
            {askRows.map((row) => (
              <DepthRow key={row.key} row={row} side="ask" />
            ))}
            <div className="dp-mono my-0.5 flex items-center justify-between border-y border-border bg-elevated px-3 py-1">
              <PriceCell value={midText} direction={tDir} size="sm" flashKey={tickSeq} />
              <span className="text-[11px] text-muted-foreground">0.16 bps</span>
            </div>
            {bidRows.map((row) => (
              <DepthRow key={row.key} row={row} side="bid" />
            ))}
          </div>
        </div>

        <div className="hidden h-[296px] flex-col justify-between bg-surface p-3 lg:flex">
          <div className="space-y-2">
            <div className="dp-radius grid grid-cols-2 border border-border bg-elevated p-0.5 text-center text-[11px] font-semibold">
              <span className="dp-radius-sm bg-buy py-1 text-[var(--buy-foreground)]">Buy</span>
              <span className="py-1 text-muted-foreground">Sell</span>
            </div>
            <div className="dp-mono dp-radius flex h-8 items-center justify-between border border-input bg-elevated px-2.5 text-[11px]">
              <span className="text-foreground">{midText}</span>
              <span className="text-muted-foreground">{quote}</span>
            </div>
            <div className="dp-mono dp-radius flex h-8 items-center justify-between border border-input bg-elevated px-2.5 text-[11px]">
              <span className="text-foreground">0.1500</span>
              <span className="text-muted-foreground">BTC</span>
            </div>
            <div className="dp-mono grid grid-cols-4 gap-1 text-center text-[11px]">
              {["25%", "50%", "75%", "100%"].map((p) => (
                <span
                  key={p}
                  className="dp-radius-sm border border-border bg-elevated py-0.5 text-muted-foreground"
                >
                  {p}
                </span>
              ))}
            </div>
          </div>

          <div className="space-y-2 border-t border-border pt-2">
            <div className="dp-mono flex items-center justify-between text-[11px]">
              <span className="font-sans text-muted-foreground">Cost</span>
              <span className="font-semibold text-foreground">14,142.07 {quote}</span>
            </div>
            <div className="dp-radius flex h-9 items-center justify-center bg-buy text-[12px] font-semibold text-[var(--buy-foreground)]">
              Buy BTC
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

"use client";

import { useMemo, useRef, type PointerEvent as ReactPointerEvent } from "react";
import dynamic from "next/dynamic";
import Decimal from "decimal.js";
import { motion } from "motion/react";
import {
  ArrowDown,
  ArrowDownRight,
  ArrowUp,
  ArrowUpRight,
  ChevronDown,
  GripHorizontal,
  Info,
  X,
} from "lucide-react";
import { cn } from "cn";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import {
  computeOrderPreview,
  formatDecimal,
  formatGroupedDecimal,
  sanitizeDecimalInput,
  toDecimal,
} from "@/lib/decimal";
import {
  MOCK_BALANCES,
  MOCK_MARKETS,
  buildBook,
  buildMockCandles,
  buildTrades,
  toBookRows,
  type MockMarketPair,
  type MockTimeframe,
  type MockUserFill,
  type MockUserOrder,
} from "../../_lib/mock-data";
import {
  PREVIEW_DIRECTIONS,
  type PreviewDirectionId,
  type PreviewMode,
  type PreviewTheme,
} from "../../_lib/preview-config";
import { useFitRows } from "../../_lib/preview-hooks";
import {
  DepthRow,
  EmptyState,
  ErrorState,
  LoadingSkeleton,
  PriceCell,
  Segmented,
  TicketSummary,
} from "../primitives/ui-primitives";

const DynamicChart = dynamic(
  () =>
    import("../preview-candlestick-chart").then(
      (mod) => mod.PreviewCandlestickChart,
    ),
  {
    ssr: false,
    loading: () => <LoadingSkeleton rows={7} />,
  },
);

const TIMEFRAME_OPTIONS = [
  { id: "1m", label: "1m" },
  { id: "5m", label: "5m" },
  { id: "15m", label: "15m" },
  { id: "1h", label: "1h" },
  { id: "4h", label: "4h" },
  { id: "1d", label: "1d" },
] as const;

const PCT_CHIPS = [25, 50, 75, 100] as const;

export type PanelStatus = "ready" | "loading" | "error";

export function PairDropdown({
  dir,
  theme,
  pairLabel,
  quote,
  onSelect,
  size = "md",
}: {
  dir: PreviewDirectionId;
  theme: PreviewTheme;
  pairLabel: string;
  quote: string;
  onSelect: (base: string) => void;
  size?: "sm" | "md" | "lg";
}) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          className="dp-focus dp-radius inline-flex shrink-0 items-center gap-1.5 px-1.5 py-1 text-left transition-colors hover:bg-elevated"
        >
          <span
            className={cn(
              "dp-mono font-semibold text-foreground",
              size === "lg"
                ? "text-[16px]"
                : size === "sm"
                  ? "text-[12px]"
                  : "text-[14px] sm:text-[16px]",
            )}
          >
            {pairLabel}
          </span>
          <ChevronDown className="size-3.5 text-muted-foreground" aria-hidden />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align="start"
        data-dp-dir={dir}
        data-dp-theme={theme}
        className="dp-root dp-radius w-56 border border-border bg-popover p-1 text-popover-foreground"
      >
        {MOCK_MARKETS.map((m) => (
          <DropdownMenuItem
            key={m.base}
            onClick={() => onSelect(m.base)}
            className="dp-mono flex cursor-pointer justify-between px-2.5 py-1.5 text-[12px]"
          >
            <span className="font-semibold text-foreground">
              {m.base} / {quote}
            </span>
            <span className="text-muted-foreground">
              ${formatGroupedDecimal(m.price, m.tickDecimals)}
            </span>
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

export function ChartModule({
  dir,
  theme,
  market,
  timeframe,
  onTimeframeChange,
  midDecimal,
  panelStatus = "ready",
  onRetry,
  className,
}: {
  dir: PreviewDirectionId;
  theme: PreviewTheme;
  market: MockMarketPair;
  timeframe: MockTimeframe;
  onTimeframeChange: (tf: MockTimeframe) => void;
  midDecimal: Decimal;
  panelStatus?: PanelStatus;
  onRetry?: () => void;
  className?: string;
}) {
  const palette = PREVIEW_DIRECTIONS[dir].chart[theme];
  const lastClose = midDecimal.toNumber();
  const { candles, volumes } = useMemo(
    () => buildMockCandles(timeframe, palette.upVol, palette.downVol, market, lastClose),
    [timeframe, palette.upVol, palette.downVol, market, lastClose],
  );
  const latest = candles[candles.length - 1];

  return (
    <section
      aria-label="Price chart"
      data-panel="chart"
      className={cn("flex h-full min-h-0 flex-col bg-surface", className)}
    >
      <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-border px-3 py-1.5">
        <Segmented
          ariaLabel="Chart timeframe"
          variant="compact"
          options={TIMEFRAME_OPTIONS}
          value={timeframe}
          onChange={onTimeframeChange}
        />

        {latest ? (
          <div className="dp-mono hidden items-center gap-3 text-[11px] text-muted-foreground sm:flex">
            <span>
              O <span className="text-foreground">{formatGroupedDecimal(latest.open, market.tickDecimals)}</span>
            </span>
            <span>
              H <span className="text-buy">{formatGroupedDecimal(latest.high, market.tickDecimals)}</span>
            </span>
            <span>
              L <span className="text-sell">{formatGroupedDecimal(latest.low, market.tickDecimals)}</span>
            </span>
            <span>
              C <span className="text-foreground">{formatGroupedDecimal(latest.close, market.tickDecimals)}</span>
            </span>
          </div>
        ) : null}
      </div>

      <div className="min-h-0 flex-1 overflow-hidden">
        {panelStatus === "loading" ? (
          <LoadingSkeleton rows={8} />
        ) : panelStatus === "error" ? (
          <ErrorState message="Chart feed unavailable." onAction={() => onRetry?.()} />
        ) : (
          <DynamicChart
            datasetKey={`${market.base}:${timeframe}`}
            candles={candles}
            volumes={volumes}
            precision={market.tickDecimals}
            palette={palette}
          />
        )}
      </div>
    </section>
  );
}

export function AutoFitOrderBook({
  dir,
  theme,
  market,
  midDecimal,
  midFormatted,
  tickDir,
  tickSeq,
  groupStep,
  onGroupStepChange,
  onSelectPrice,
  panelStatus = "ready",
  onRetry,
  ruled = false,
  headerSlot,
  showMidBar = true,
  splitHorizontal = false,
  className,
}: {
  dir: PreviewDirectionId;
  theme: PreviewTheme;
  market: MockMarketPair;
  midDecimal: Decimal;
  midFormatted: string;
  tickDir: "up" | "down";
  tickSeq: number;
  groupStep: string;
  onGroupStepChange: (v: string) => void;
  onSelectPrice: (pricePlain: string) => void;
  panelStatus?: PanelStatus;
  onRetry?: () => void;
  ruled?: boolean;
  headerSlot?: React.ReactNode;
  showMidBar?: boolean;
  splitHorizontal?: boolean;
  className?: string;
}) {
  const rowPx = PREVIEW_DIRECTIONS[dir].density.rowPx;
  const [asksRef, askFit] = useFitRows<HTMLDivElement>(rowPx, 24, 9);
  const [bidsRef, bidFit] = useFitRows<HTMLDivElement>(rowPx, 24, 9);

  const levelCount = Math.max(askFit, bidFit, 6);
  const { asks, bids } = useMemo(
    () => buildBook(market, midDecimal, levelCount),
    [market, midDecimal, levelCount],
  );

  const askRows = useMemo(
    () => toBookRows(asks.slice(0, askFit), market, "ask").reverse(),
    [asks, askFit, market],
  );
  const bidRows = useMemo(
    () => toBookRows(bids.slice(0, bidFit), market, "bid"),
    [bids, bidFit, market],
  );

  const groupControl = (
    <Select value={groupStep} onValueChange={onGroupStepChange}>
      <SelectTrigger
        size="sm"
        aria-label="Price grouping"
        className="dp-input dp-mono h-6 w-[76px] px-2 text-[11px]"
      >
        <SelectValue />
      </SelectTrigger>
      <SelectContent
        data-dp-dir={dir}
        data-dp-theme={theme}
        position="popper"
        align="end"
        className="dp-root dp-radius border border-border bg-popover text-popover-foreground"
      >
        {["0.01", "0.50", "1.00", "5.00"].map((step) => (
          <SelectItem key={step} value={step} className="dp-mono text-[12px]">
            {step}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );

  return (
    <section
      aria-label="Order book"
      data-panel="orderbook"
      className={cn("flex h-full min-h-0 flex-col bg-surface", className)}
    >
      <div className="flex shrink-0 items-center justify-between border-b border-border px-3 py-1.5">
        {headerSlot ?? (
          <h2 className="text-[12px] font-semibold text-foreground">Order Book</h2>
        )}
        {groupControl}
      </div>

      {panelStatus === "loading" ? (
        <LoadingSkeleton rows={10} />
      ) : panelStatus === "error" ? (
        <ErrorState message="Book unavailable." onAction={() => onRetry?.()} />
      ) : splitHorizontal ? (
        /* Side-by-side bids & asks table (Direction C editorial ledger) */
        <div className="grid min-h-0 flex-1 grid-cols-2 divide-x divide-border overflow-hidden">
          <div className="flex min-h-0 flex-col">
            <div className="grid shrink-0 grid-cols-2 border-b border-border px-3 py-1.5 text-[11px] font-medium text-muted-foreground">
              <span>Bid</span>
              <span className="text-right">Size</span>
            </div>
            <div ref={bidsRef} className="min-h-0 flex-1 overflow-hidden">
              {bidRows.map((row) => (
                <DepthRow
                  key={row.key}
                  row={row}
                  side="bid"
                  showSum={false}
                  ruled={ruled}
                  onSelect={onSelectPrice}
                />
              ))}
            </div>
          </div>
          <div className="flex min-h-0 flex-col">
            <div className="grid shrink-0 grid-cols-2 border-b border-border px-3 py-1.5 text-[11px] font-medium text-muted-foreground">
              <span>Ask</span>
              <span className="text-right">Size</span>
            </div>
            <div ref={asksRef} className="min-h-0 flex-1 overflow-hidden">
              {[...askRows].reverse().map((row) => (
                <DepthRow
                  key={row.key}
                  row={row}
                  side="ask"
                  showSum={false}
                  ruled={ruled}
                  onSelect={onSelectPrice}
                />
              ))}
            </div>
          </div>
        </div>
      ) : (
        <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
          <div className="grid shrink-0 grid-cols-3 border-b border-border px-3 py-1 text-[11px] font-medium text-muted-foreground">
            <span>Price</span>
            <span className="text-right">Size</span>
            <span className="text-right">Sum</span>
          </div>

          <div
            ref={asksRef}
            className="flex min-h-0 flex-1 flex-col justify-end overflow-hidden"
          >
            {askRows.map((row) => (
              <DepthRow
                key={row.key}
                row={row}
                side="ask"
                ruled={ruled}
                onSelect={onSelectPrice}
              />
            ))}
          </div>

          {showMidBar ? (
            <div className="dp-mono flex shrink-0 items-center justify-between border-y border-border bg-elevated px-3 py-1.5">
              <PriceCell
                value={midFormatted}
                direction={tickDir}
                size="md"
                flashKey={tickSeq}
                testId="book-mid-price"
                className="min-w-[98px]"
              />
              <span className="text-[11px] text-muted-foreground">
                {market.spreadBps} bps
              </span>
            </div>
          ) : null}

          <div
            ref={bidsRef}
            className="flex min-h-0 flex-1 flex-col justify-start overflow-hidden"
          >
            {bidRows.map((row) => (
              <DepthRow
                key={row.key}
                row={row}
                side="bid"
                ruled={ruled}
                onSelect={onSelectPrice}
              />
            ))}
          </div>
        </div>
      )}
    </section>
  );
}

export function AutoFitRecentTrades({
  dir,
  market,
  onSelectPrice,
  panelStatus = "ready",
  onRetry,
  ruled = false,
  headerSlot,
  className,
}: {
  dir: PreviewDirectionId;
  market: MockMarketPair;
  onSelectPrice: (pricePlain: string) => void;
  panelStatus?: PanelStatus;
  onRetry?: () => void;
  ruled?: boolean;
  headerSlot?: React.ReactNode;
  className?: string;
}) {
  const rowPx = PREVIEW_DIRECTIONS[dir].density.rowPx;
  const [bodyRef, fitCount] = useFitRows<HTMLDivElement>(rowPx, 36, 10);
  const allTrades = useMemo(() => buildTrades(market, 36), [market]);
  const visible = allTrades.slice(0, Math.max(fitCount, 4));

  return (
    <section
      aria-label="Recent trades"
      data-panel="trades"
      className={cn("flex h-full min-h-0 flex-col bg-surface", className)}
    >
      {headerSlot !== null ? (
        <div className="flex shrink-0 items-center justify-between border-b border-border px-3 py-1.5">
          {headerSlot ?? (
            <h2 className="text-[12px] font-semibold text-foreground">Trades</h2>
          )}
        </div>
      ) : null}

      {panelStatus === "loading" ? (
        <LoadingSkeleton rows={6} />
      ) : panelStatus === "error" ? (
        <ErrorState message="Tape unavailable." onAction={() => onRetry?.()} />
      ) : (
        <>
          <div className="grid shrink-0 grid-cols-3 border-b border-border px-3 py-1 text-[11px] font-medium text-muted-foreground">
            <span>Price</span>
            <span className="text-right">Size</span>
            <span className="text-right">Time</span>
          </div>
          <div ref={bodyRef} className="min-h-0 flex-1 overflow-hidden">
            {visible.map((t) => {
              const isBuy = t.side === "BUY";
              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => onSelectPrice(t.pricePlain)}
                  style={{ height: "var(--dp-row)" }}
                  className={cn(
                    "dp-inset-focus dp-mono dp-data grid w-full shrink-0 grid-cols-3 items-center px-3 text-left transition-colors hover:bg-elevated",
                    ruled && "border-b border-border/60",
                  )}
                >
                  <span
                    className={cn(
                      "inline-flex items-center gap-0.5 font-medium",
                      isBuy ? "text-buy" : "text-sell",
                    )}
                  >
                    {isBuy ? (
                      <ArrowUp className="size-2.5 shrink-0" aria-hidden />
                    ) : (
                      <ArrowDown className="size-2.5 shrink-0" aria-hidden />
                    )}
                    <span>{t.priceText}</span>
                  </span>
                  <span className="text-right text-foreground">{t.sizeText}</span>
                  <span className="text-right text-muted-foreground">{t.time}</span>
                </button>
              );
            })}
          </div>
        </>
      )}
    </section>
  );
}

export interface OrderTicketSharedProps {
  dir: PreviewDirectionId;
  theme: PreviewTheme;
  mode: PreviewMode;
  market: MockMarketPair;
  side: "BUY" | "SELL";
  onSideChange: (s: "BUY" | "SELL") => void;
  orderType: "LIMIT" | "MARKET";
  onOrderTypeChange: (t: "LIMIT" | "MARKET") => void;
  price: string;
  onPriceChange: (v: string) => void;
  amount: string;
  onAmountChange: (v: string) => void;
  selectedPct: number;
  onSelectPct: (pct: number) => void;
  midFormatted: string;
  idPrefix: string;
  onSubmit: () => void;
  amountInputRef?: React.RefObject<HTMLInputElement | null>;
}

export function OrderTicketModule({
  variant,
  dir,
  theme,
  mode,
  market,
  side,
  onSideChange,
  orderType,
  onOrderTypeChange,
  price,
  onPriceChange,
  amount,
  onAmountChange,
  selectedPct,
  onSelectPct,
  midFormatted,
  idPrefix,
  onSubmit,
  amountInputRef,
  className,
}: OrderTicketSharedProps & {
  variant: "compact" | "card" | "ledger";
  className?: string;
}) {
  const balances = MOCK_BALANCES[mode];
  const quote = balances.quoteSymbol;
  const availBal = side === "BUY" ? balances.quoteAvailable : balances.baseAvailable;
  const availSym = side === "BUY" ? quote : market.base;
  const effectivePrice =
    orderType === "MARKET" ? midFormatted.replace(/,/g, "") : price;

  const preview = useMemo(
    () =>
      computeOrderPreview({
        side,
        price: effectivePrice,
        quantity: amount,
        takerFeeRate: "0.001",
        quotePrecision: quote === "VUSD" ? 2 : 6,
      }),
    [side, effectivePrice, amount, quote],
  );

  const availDec = toDecimal(availBal);
  const insufficient =
    preview.valid && availDec !== null && preview.requiredLock.gt(availDec);

  const costText = preview.valid ? formatGroupedDecimal(preview.notional, 2) : "0.00";
  const feeText = preview.valid ? preview.estimatedFee.toFixed(2) : "0.00";
  const availText = formatGroupedDecimal(availBal, side === "BUY" ? 2 : 4, "0.00");

  const priceInputEl =
    orderType === "LIMIT" ? (
      <div className="relative flex flex-1 items-center">
        <input
          id={`${idPrefix}-price`}
          type="text"
          inputMode="decimal"
          autoComplete="off"
          spellCheck={false}
          value={price}
          onChange={(e) => onPriceChange(sanitizeDecimalInput(e.target.value))}
          placeholder={formatDecimal(midFormatted.replace(/,/g, ""), market.tickDecimals)}
          className="dp-input dp-input-h dp-mono w-full px-2.5 pr-12 text-[12px] font-medium"
        />
        <span className="dp-mono pointer-events-none absolute right-2.5 text-[11px] font-medium text-muted-foreground">
          {quote}
        </span>
      </div>
    ) : (
      <div className="dp-radius dp-input-h flex flex-1 items-center justify-between border border-border bg-elevated px-2.5 text-[12px]">
        <span className="font-medium text-foreground">Best quote</span>
        <Tooltip>
          <TooltipTrigger asChild>
            <button
              type="button"
              aria-label="Market price slippage details"
              className="dp-focus rounded text-muted-foreground hover:text-foreground"
            >
              <Info className="size-3.5" />
            </button>
          </TooltipTrigger>
          <TooltipContent
            data-dp-dir={dir}
            data-dp-theme={theme}
            className="dp-root border border-border bg-popover text-popover-foreground"
          >
            Protected limit within 0.2% of best quote.
          </TooltipContent>
        </Tooltip>
      </div>
    );

  const amountInputEl = (
    <div className="relative flex flex-1 items-center">
      <input
        ref={amountInputRef}
        id={`${idPrefix}-amount`}
        type="text"
        inputMode="decimal"
        autoComplete="off"
        spellCheck={false}
        value={amount}
        onChange={(e) => onAmountChange(sanitizeDecimalInput(e.target.value))}
        placeholder="0.0000"
        className="dp-input dp-input-h dp-mono w-full px-2.5 pr-12 text-[12px] font-medium"
      />
      <span className="dp-mono pointer-events-none absolute right-2.5 text-[11px] font-medium text-muted-foreground">
        {market.base}
      </span>
    </div>
  );

  return (
    <form
      aria-label="Order ticket"
      data-panel="ticket"
      onSubmit={(e) => {
        e.preventDefault();
        onSubmit();
      }}
      className={cn(
        variant === "card" ? "flex flex-col gap-2 p-2.5" : "dp-pad dp-stack",
        "bg-surface",
        className,
      )}
    >
      {/* Buy / Sell Segmented Switch */}
      <div
        role="group"
        aria-label="Order side"
        className={cn(
          "dp-radius grid grid-cols-2 border border-border bg-elevated p-0.5",
          variant === "card" && "p-1",
        )}
      >
        <button
          type="button"
          onClick={() => onSideChange("BUY")}
          className={cn(
            "dp-focus dp-radius-sm text-[12px] font-semibold transition-colors",
            variant === "card" ? "h-8" : "h-8",
            side === "BUY"
              ? "bg-buy text-[var(--buy-foreground)]"
              : "text-muted-foreground hover:text-foreground",
          )}
        >
          Buy
        </button>
        <button
          type="button"
          onClick={() => onSideChange("SELL")}
          className={cn(
            "dp-focus dp-radius-sm text-[12px] font-semibold transition-colors",
            variant === "card" ? "h-8" : "h-8",
            side === "SELL"
              ? "bg-sell text-[var(--sell-foreground)]"
              : "text-muted-foreground hover:text-foreground",
          )}
        >
          Sell
        </button>
      </div>

      {/* Order Type Control */}
      <div className="flex items-center justify-between border-b border-border pb-1.5">
        <Segmented
          ariaLabel="Order type"
          variant={variant === "card" ? "pill" : "underline"}
          options={[
            { id: "LIMIT", label: "Limit" },
            { id: "MARKET", label: "Market" },
          ]}
          value={orderType}
          onChange={onOrderTypeChange}
        />
        {orderType === "LIMIT" ? (
          <button
            type="button"
            onClick={() => onPriceChange(midFormatted.replace(/,/g, ""))}
            className="dp-focus dp-mono rounded px-1 text-[11px] font-medium text-primary hover:underline"
          >
            Mid {midFormatted}
          </button>
        ) : null}
      </div>

      {/* Direction C: horizontal label-left / input-right editorial form */}
      {variant === "ledger" ? (
        <div className="space-y-2.5">
          <div className="grid grid-cols-[64px_1fr] items-center gap-2">
            <label
              htmlFor={`${idPrefix}-price`}
              className="text-[12px] font-medium text-muted-foreground"
            >
              Price
            </label>
            {priceInputEl}
          </div>
          <div className="grid grid-cols-[64px_1fr] items-center gap-2">
            <label
              htmlFor={`${idPrefix}-amount`}
              className="text-[12px] font-medium text-muted-foreground"
            >
              Amount
            </label>
            {amountInputEl}
          </div>
          <div className="grid grid-cols-4 gap-1.5 pl-[72px]">
            {PCT_CHIPS.map((pct) => (
              <button
                key={pct}
                type="button"
                onClick={() => onSelectPct(pct)}
                className={cn(
                  "dp-focus dp-mono dp-radius-sm h-7 border text-[11px] font-medium transition-colors",
                  selectedPct === pct
                    ? "border-primary bg-[var(--dp-brand-tint)] font-semibold text-primary"
                    : "border-input bg-elevated text-muted-foreground hover:text-foreground",
                )}
              >
                {pct}%
              </button>
            ))}
          </div>
        </div>
      ) : (
        /* Direction A (compact) & Direction B (card + range slider) */
        <div className={variant === "card" ? "space-y-2" : "space-y-2.5"}>
          <div className="space-y-1">
            <label
              htmlFor={`${idPrefix}-price`}
              className="block text-[11px] font-medium text-muted-foreground"
            >
              Price
            </label>
            {priceInputEl}
          </div>

          <div className="space-y-1">
            <div className="flex items-center justify-between text-[11px]">
              <label
                htmlFor={`${idPrefix}-amount`}
                className="font-medium text-muted-foreground"
              >
                Amount
              </label>
              <span className="dp-mono text-[11px] text-muted-foreground">
                Min {market.minQty}
              </span>
            </div>
            {amountInputEl}
          </div>

          {variant === "card" ? (
            <div className="space-y-1 pt-0.5">
              <div className="flex items-center justify-between text-[11px]">
                <label
                  htmlFor={`${idPrefix}-pct-range`}
                  className="text-muted-foreground"
                >
                  Allocation
                </label>
                <span className="dp-mono font-semibold text-primary">
                  {selectedPct}%
                </span>
              </div>
              <input
                id={`${idPrefix}-pct-range`}
                type="range"
                min={0}
                max={100}
                step={5}
                value={selectedPct}
                onChange={(e) => onSelectPct(Number(e.target.value))}
                className="dp-range w-full cursor-pointer"
              />
              <div className="grid grid-cols-4 gap-1.5">
                {PCT_CHIPS.map((pct) => (
                  <button
                    key={pct}
                    type="button"
                    onClick={() => onSelectPct(pct)}
                    className={cn(
                      "dp-focus dp-mono dp-radius-sm h-6 border text-[11px] font-medium transition-colors",
                      selectedPct === pct
                        ? "border-primary bg-[var(--dp-brand-tint)] font-semibold text-primary"
                        : "border-input bg-elevated text-muted-foreground hover:text-foreground",
                    )}
                  >
                    {pct}%
                  </button>
                ))}
              </div>
            </div>
          ) : (
            <div className="grid grid-cols-4 gap-1.5">
              {PCT_CHIPS.map((pct) => (
                <button
                  key={pct}
                  type="button"
                  onClick={() => onSelectPct(pct)}
                  className={cn(
                    "dp-focus dp-mono dp-radius-sm h-7 border text-[11px] font-medium transition-colors",
                    selectedPct === pct
                      ? "border-primary bg-[var(--dp-brand-tint)] font-semibold text-primary"
                      : "border-input bg-elevated text-muted-foreground hover:text-foreground",
                  )}
                >
                  {pct}%
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      {insufficient ? (
        <p
          role="alert"
          className="dp-radius border border-sell/40 bg-sell-depth px-2.5 py-1.5 text-[11px] font-medium text-sell"
        >
          Insufficient {availSym}.
        </p>
      ) : null}

      <TicketSummary
        dir={dir}
        theme={theme}
        costText={costText}
        feeText={feeText}
        availableText={availText}
        quoteSymbol={quote}
        availableSymbol={availSym}
      />

      {/* Primary Submit: 44px tall per hierarchy goal */}
      <motion.button
        type="submit"
        whileTap={{ scale: 0.99 }}
        disabled={insufficient || !amount}
        className={cn(
          "dp-focus dp-radius h-11 w-full text-[14px] font-semibold transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-45",
          side === "BUY"
            ? "bg-buy text-[var(--buy-foreground)]"
            : "bg-sell text-[var(--sell-foreground)]",
        )}
      >
        {side === "BUY" ? `Buy ${market.base}` : `Sell ${market.base}`}
      </motion.button>
    </form>
  );
}

export function AccountBalancesCard({
  mode,
  market,
  className,
}: {
  mode: PreviewMode;
  market: MockMarketPair;
  className?: string;
}) {
  const balances = MOCK_BALANCES[mode];
  const rows = [
    { asset: balances.quoteSymbol, avail: formatGroupedDecimal(balances.quoteAvailable, 2), locked: mode === "DEMO" ? "23,462.50" : "7,488.00" },
    { asset: market.base, avail: balances.baseAvailable, locked: mode === "DEMO" ? "0.1000" : "0.0300" },
    { asset: "ETH", avail: mode === "DEMO" ? "4.850" : "1.200", locked: "0.000" },
    { asset: "SOL", avail: mode === "DEMO" ? "42.00" : "14.50", locked: mode === "DEMO" ? "8.00" : "0.00" },
    { asset: "BNB", avail: mode === "DEMO" ? "11.25" : "2.40", locked: "0.00" },
    { asset: "XRP", avail: mode === "DEMO" ? "1,800.0" : "450.0", locked: "0.0" },
    { asset: "ADA", avail: mode === "DEMO" ? "2,400.0" : "600.0", locked: "0.0" },
    { asset: "DOGE", avail: mode === "DEMO" ? "5,200" : "1,250", locked: "0" },
    { asset: "LTC", avail: mode === "DEMO" ? "18.50" : "4.00", locked: "0.00" },
    { asset: "INR", avail: mode === "DEMO" ? "0.00" : "85,000.00", locked: "0.00" },
  ];

  return (
    <section
      aria-label="Account balances"
      data-panel="balances"
      className={cn("flex min-h-0 flex-col bg-surface", className)}
    >
      <div className="flex shrink-0 items-center justify-between border-b border-border px-3 py-1.5">
        <h2 className="text-[12px] font-semibold text-foreground">Balances</h2>
        <span className="dp-mono text-[11px] font-medium text-muted-foreground">
          {mode === "DEMO" ? "Demo" : "Spot"}
        </span>
      </div>
      <div className="grid shrink-0 grid-cols-3 border-b border-border px-3 py-1 text-[11px] font-medium text-muted-foreground">
        <span>Asset</span>
        <span className="text-right">Available</span>
        <span className="text-right">Locked</span>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto divide-y divide-border/60">
        {rows.map((r) => (
          <div
            key={r.asset}
            style={{ height: "var(--dp-row)" }}
            className="dp-mono dp-data grid grid-cols-3 items-center px-3"
          >
            <span className="font-semibold text-foreground">{r.asset}</span>
            <span className="text-right text-foreground">{r.avail}</span>
            <span className="text-right text-muted-foreground">{r.locked}</span>
          </div>
        ))}
      </div>
    </section>
  );
}

export function ResizableOrdersDock({
  height,
  onHeightChange,
  openOrders,
  historyOrders,
  fills,
  activeTab,
  onTabChange,
  onCancelOrder,
  onNewOrder,
  panelStatus = "ready",
  onRetry,
  floating = false,
  resizable = true,
  className,
}: {
  height?: number;
  onHeightChange?: (next: number) => void;
  openOrders: MockUserOrder[];
  historyOrders: MockUserOrder[];
  fills: MockUserFill[];
  activeTab: "open" | "history" | "fills";
  onTabChange: (t: "open" | "history" | "fills") => void;
  onCancelOrder: (id: string) => void;
  onNewOrder: () => void;
  panelStatus?: PanelStatus;
  onRetry?: () => void;
  floating?: boolean;
  resizable?: boolean;
  className?: string;
}) {
  const dragStartRef = useRef<{ y: number; h: number } | null>(null);

  function handlePointerDown(e: ReactPointerEvent<HTMLDivElement>) {
    if (!resizable || height === undefined || !onHeightChange) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    dragStartRef.current = { y: e.clientY, h: height };
  }

  function handlePointerMove(e: ReactPointerEvent<HTMLDivElement>) {
    if (!dragStartRef.current || !onHeightChange) return;
    const delta = dragStartRef.current.y - e.clientY;
    onHeightChange(Math.max(150, Math.min(340, Math.round(dragStartRef.current.h + delta))));
  }

  function handlePointerUp() {
    dragStartRef.current = null;
  }

  return (
    <section
      aria-label="Orders and fills"
      data-panel="orders"
      style={height !== undefined ? { height } : undefined}
      className={cn(
        "flex shrink-0 flex-col overflow-hidden bg-surface",
        floating ? "dp-radius border border-border" : "border-t border-border",
        className,
      )}
    >
      {resizable && height !== undefined && onHeightChange ? (
        <div
          role="separator"
          aria-orientation="horizontal"
          aria-label="Resize orders panel"
          aria-valuenow={height}
          aria-valuemin={150}
          aria-valuemax={340}
          tabIndex={0}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onKeyDown={(e) => {
            if (e.key === "ArrowUp") {
              e.preventDefault();
              onHeightChange(Math.min(340, height + 20));
            } else if (e.key === "ArrowDown") {
              e.preventDefault();
              onHeightChange(Math.max(150, height - 20));
            }
          }}
          className="dp-inset-focus flex h-2 shrink-0 cursor-row-resize items-center justify-center border-b border-border bg-elevated/60 text-muted-foreground hover:text-foreground"
        >
          <GripHorizontal className="size-3" aria-hidden />
        </div>
      ) : null}

      <div className="flex shrink-0 items-center justify-between border-b border-border px-3">
        <Segmented
          ariaLabel="Orders views"
          variant="underline"
          options={[
            { id: "open", label: `Open (${openOrders.length})` },
            { id: "history", label: `History (${historyOrders.length})` },
            { id: "fills", label: `Fills (${fills.length})` },
          ]}
          value={activeTab}
          onChange={onTabChange}
        />
      </div>

      <div className="min-h-0 flex-1 overflow-auto">
        {panelStatus === "loading" ? (
          <LoadingSkeleton rows={4} />
        ) : panelStatus === "error" ? (
          <ErrorState message="Orders failed to load." onAction={() => onRetry?.()} />
        ) : activeTab === "open" ? (
          openOrders.length === 0 ? (
            <EmptyState
              message="No open orders."
              actionLabel="New Order"
              onAction={onNewOrder}
            />
          ) : (
            <table className="w-full border-collapse text-left text-[12px]">
              <thead className="sticky top-0 bg-surface">
                <tr className="border-b border-border text-[11px] font-medium text-muted-foreground">
                  <th className="px-3 py-1.5 font-medium">Pair</th>
                  <th className="px-3 py-1.5 font-medium">Side</th>
                  <th className="px-3 py-1.5 text-right font-medium">Price</th>
                  <th className="px-3 py-1.5 text-right font-medium">Amount</th>
                  <th className="px-3 py-1.5 text-right font-medium">Filled</th>
                  <th className="px-3 py-1.5 text-right font-medium">Status</th>
                  <th className="px-3 py-1.5 text-right font-medium">Action</th>
                </tr>
              </thead>
              <tbody className="dp-mono divide-y divide-border/70">
                {openOrders.map((order) => (
                  <tr key={order.id} className="hover:bg-elevated">
                    <td className="px-3 py-1.5 font-semibold text-foreground">{order.pair}</td>
                    <td className="px-3 py-1.5">
                      <span
                        className={cn(
                          "inline-flex items-center gap-0.5 font-semibold",
                          order.side === "BUY" ? "text-buy" : "text-sell",
                        )}
                      >
                        {order.side === "BUY" ? (
                          <ArrowUpRight className="size-3" aria-hidden />
                        ) : (
                          <ArrowDownRight className="size-3" aria-hidden />
                        )}
                        {order.side}
                      </span>
                    </td>
                    <td className="px-3 py-1.5 text-right text-foreground">{order.price}</td>
                    <td className="px-3 py-1.5 text-right text-foreground">{order.amount}</td>
                    <td className="px-3 py-1.5 text-right text-muted-foreground">{order.filled}</td>
                    <td className="px-3 py-1.5 text-right">
                      <span className="dp-radius-sm bg-elevated px-1.5 py-0.5 text-[11px] font-medium text-foreground">
                        {order.status}
                      </span>
                    </td>
                    <td className="px-3 py-1.5 text-right">
                      <button
                        type="button"
                        onClick={() => onCancelOrder(order.id)}
                        className="dp-focus dp-radius-sm inline-flex items-center gap-1 border border-sell/40 bg-sell-depth px-2 py-0.5 font-sans text-[11px] font-semibold text-sell transition-opacity hover:opacity-85"
                      >
                        <X className="size-3" aria-hidden />
                        <span>Cancel</span>
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )
        ) : activeTab === "history" ? (
          <table className="w-full border-collapse text-left text-[12px]">
            <thead className="sticky top-0 bg-surface">
              <tr className="border-b border-border text-[11px] font-medium text-muted-foreground">
                <th className="px-3 py-1.5 font-medium">Time</th>
                <th className="px-3 py-1.5 font-medium">Pair</th>
                <th className="px-3 py-1.5 font-medium">Side</th>
                <th className="px-3 py-1.5 text-right font-medium">Price</th>
                <th className="px-3 py-1.5 text-right font-medium">Filled</th>
                <th className="px-3 py-1.5 text-right font-medium">Status</th>
              </tr>
            </thead>
            <tbody className="dp-mono divide-y divide-border/70">
              {historyOrders.map((o) => (
                <tr key={o.id} className="hover:bg-elevated">
                  <td className="px-3 py-1.5 text-muted-foreground">{o.time}</td>
                  <td className="px-3 py-1.5 font-semibold text-foreground">{o.pair}</td>
                  <td
                    className={cn(
                      "px-3 py-1.5 font-semibold",
                      o.side === "BUY" ? "text-buy" : "text-sell",
                    )}
                  >
                    {o.side}
                  </td>
                  <td className="px-3 py-1.5 text-right text-foreground">{o.price}</td>
                  <td className="px-3 py-1.5 text-right text-foreground">
                    {o.filled} / {o.amount}
                  </td>
                  <td className="px-3 py-1.5 text-right">
                    <span className="dp-radius-sm bg-elevated px-1.5 py-0.5 text-[11px] text-muted-foreground">
                      {o.status}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          <table className="w-full border-collapse text-left text-[12px]">
            <thead className="sticky top-0 bg-surface">
              <tr className="border-b border-border text-[11px] font-medium text-muted-foreground">
                <th className="px-3 py-1.5 font-medium">Time</th>
                <th className="px-3 py-1.5 font-medium">Pair</th>
                <th className="px-3 py-1.5 font-medium">Side</th>
                <th className="px-3 py-1.5 text-right font-medium">Price</th>
                <th className="px-3 py-1.5 text-right font-medium">Size</th>
                <th className="px-3 py-1.5 text-right font-medium">Fee</th>
              </tr>
            </thead>
            <tbody className="dp-mono divide-y divide-border/70">
              {fills.map((f) => (
                <tr key={f.id} className="hover:bg-elevated">
                  <td className="px-3 py-1.5 text-muted-foreground">{f.time}</td>
                  <td className="px-3 py-1.5 font-semibold text-foreground">{f.pair}</td>
                  <td
                    className={cn(
                      "px-3 py-1.5 font-semibold",
                      f.side === "BUY" ? "text-buy" : "text-sell",
                    )}
                  >
                    {f.side}
                  </td>
                  <td className="px-3 py-1.5 text-right text-foreground">{f.price}</td>
                  <td className="px-3 py-1.5 text-right text-foreground">{f.qty}</td>
                  <td className="px-3 py-1.5 text-right text-muted-foreground">{f.fee}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </section>
  );
}

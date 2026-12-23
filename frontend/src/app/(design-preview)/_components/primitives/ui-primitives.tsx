"use client";

import { useState, type ReactNode } from "react";
import {
  AlertTriangle,
  ArrowDown,
  ArrowDownRight,
  ArrowUp,
  ArrowUpRight,
  ChevronDown,
  Inbox,
  Info,
  RefreshCw,
} from "lucide-react";
import { cn } from "cn";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import type { PreviewDirectionId, PreviewTheme } from "../../_lib/preview-config";
import type { BookRow } from "../../_lib/mock-data";

export function PriceCell({
  value,
  direction,
  delta,
  size = "md",
  flashKey,
  className,
  testId,
}: {
  value: string;
  direction: "up" | "down";
  delta?: string;
  size?: "sm" | "md" | "lg" | "xl";
  flashKey?: number;
  className?: string;
  testId?: string;
}) {
  const isUp = direction === "up";
  const sizeClass =
    size === "xl"
      ? "text-[28px] leading-none font-semibold"
      : size === "lg"
        ? "text-[20px] leading-none font-semibold"
        : size === "md"
          ? "text-[14px] leading-tight font-semibold"
          : "text-[12px] leading-tight font-medium";

  const iconClass =
    size === "xl"
      ? "size-5"
      : size === "lg"
        ? "size-4"
        : size === "md"
          ? "size-3.5"
          : "size-3";

  return (
    <span
      key={flashKey !== undefined ? `${direction}-${flashKey}` : undefined}
      data-testid={testId}
      className={cn(
        "dp-mono dp-radius-sm inline-flex shrink-0 items-center gap-1",
        sizeClass,
        isUp ? "text-buy" : "text-sell",
        flashKey && flashKey > 0 ? (isUp ? "dp-tick-up" : "dp-tick-down") : undefined,
        className,
      )}
    >
      {delta !== undefined ? (
        isUp ? (
          <ArrowUpRight className={cn(iconClass, "shrink-0")} aria-hidden />
        ) : (
          <ArrowDownRight className={cn(iconClass, "shrink-0")} aria-hidden />
        )
      ) : isUp ? (
        <ArrowUp className={cn(iconClass, "shrink-0")} aria-hidden />
      ) : (
        <ArrowDown className={cn(iconClass, "shrink-0")} aria-hidden />
      )}
      <span>{delta !== undefined ? `${isUp && !delta.startsWith("+") ? "+" : ""}${delta}` : value}</span>
    </span>
  );
}

export function DepthRow({
  row,
  side,
  onSelect,
  showSum = true,
  ruled = false,
}: {
  row: BookRow;
  side: "ask" | "bid";
  onSelect?: (pricePlain: string) => void;
  showSum?: boolean;
  ruled?: boolean;
}) {
  const isAsk = side === "ask";
  const Tag = onSelect ? "button" : "div";

  return (
    <Tag
      {...(onSelect ? { type: "button" as const, onClick: () => onSelect(row.pricePlain) } : {})}
      style={{ height: "var(--dp-row)" }}
      className={cn(
        "dp-inset-focus dp-mono dp-data relative grid w-full shrink-0 items-center px-3 text-left transition-colors",
        showSum ? "grid-cols-3" : "grid-cols-2",
        onSelect && "cursor-pointer hover:bg-elevated",
        ruled && "border-b border-border/60",
      )}
    >
      <span
        aria-hidden
        className={cn(
          "dp-depth-bar pointer-events-none absolute inset-y-0 right-0",
          isAsk ? "bg-sell-depth" : "bg-buy-depth",
        )}
        style={{ width: `${Math.max(4, Math.min(100, row.depthPct))}%` }}
      />
      <span
        className={cn(
          "relative z-10 font-medium",
          isAsk ? "text-sell" : "text-buy",
        )}
      >
        {row.priceText}
      </span>
      <span className="relative z-10 text-right text-foreground">
        {row.sizeText}
      </span>
      {showSum ? (
        <span className="relative z-10 text-right text-muted-foreground">
          {row.sumText}
        </span>
      ) : null}
    </Tag>
  );
}

export function Stat({
  label,
  value,
  variant = "plain",
  className,
}: {
  label: string;
  value: ReactNode;
  variant?: "plain" | "pill" | "cell";
  className?: string;
}) {
  if (variant === "pill") {
    return (
      <div
        className={cn(
          "dp-radius flex shrink-0 items-center gap-2 border border-border bg-elevated px-2.5 py-1",
          className,
        )}
      >
        <span className="text-[11px] font-medium text-muted-foreground">{label}</span>
        <span className="dp-mono text-[12px] font-semibold text-foreground">{value}</span>
      </div>
    );
  }

  if (variant === "cell") {
    return (
      <div className={cn("flex shrink-0 flex-col border-l border-border pl-3.5", className)}>
        <span className="text-[11px] font-medium text-muted-foreground">{label}</span>
        <span className="dp-mono mt-0.5 text-[14px] font-medium text-foreground">{value}</span>
      </div>
    );
  }

  return (
    <div className={cn("shrink-0", className)}>
      <span className="block text-[11px] leading-tight text-muted-foreground">{label}</span>
      <span className="dp-mono text-[12px] font-medium text-foreground">{value}</span>
    </div>
  );
}

export function Segmented<T extends string>({
  options,
  value,
  onChange,
  ariaLabel,
  variant = "underline",
  size = "sm",
  className,
}: {
  options: readonly { id: T; label: string }[];
  value: T;
  onChange: (next: T) => void;
  ariaLabel: string;
  variant?: "underline" | "pill" | "compact";
  size?: "sm" | "md";
  className?: string;
}) {
  if (variant === "pill") {
    return (
      <div
        role="group"
        aria-label={ariaLabel}
        className={cn(
          "dp-radius inline-flex items-center gap-0.5 border border-border bg-elevated p-0.5",
          className,
        )}
      >
        {options.map((opt) => {
          const active = opt.id === value;
          return (
            <button
              key={opt.id}
              type="button"
              aria-pressed={active}
              onClick={() => onChange(opt.id)}
              className={cn(
                "dp-focus dp-radius-sm flex-1 font-medium transition-colors",
                size === "md" ? "h-8 px-3 text-[12px]" : "h-7 px-2.5 text-[11px]",
                active
                  ? "bg-surface font-semibold text-primary shadow-xs"
                  : "text-muted-foreground hover:text-foreground",
              )}
            >
              {opt.label}
            </button>
          );
        })}
      </div>
    );
  }

  if (variant === "compact") {
    return (
      <div role="group" aria-label={ariaLabel} className={cn("flex items-center gap-1", className)}>
        {options.map((opt) => {
          const active = opt.id === value;
          return (
            <button
              key={opt.id}
              type="button"
              aria-pressed={active}
              onClick={() => onChange(opt.id)}
              className={cn(
                "dp-focus dp-mono dp-radius-sm px-2 py-1 text-[11px] font-medium transition-colors",
                active
                  ? "bg-[var(--dp-brand-tint)] font-semibold text-primary"
                  : "text-muted-foreground hover:bg-elevated hover:text-foreground",
              )}
            >
              {opt.label}
            </button>
          );
        })}
      </div>
    );
  }

  return (
    <div role="tablist" aria-label={ariaLabel} className={cn("flex items-center gap-4", className)}>
      {options.map((opt) => {
        const active = opt.id === value;
        return (
          <button
            key={opt.id}
            type="button"
            role="tab"
            aria-selected={active}
            onClick={() => onChange(opt.id)}
            className={cn(
              "dp-focus -mb-px border-b-2 py-2 text-[12px] font-medium transition-colors",
              active
                ? "border-primary font-semibold text-foreground"
                : "border-transparent text-muted-foreground hover:text-foreground",
            )}
          >
            {opt.label}
          </button>
        );
      })}
    </div>
  );
}

export function TicketSummary({
  dir,
  theme,
  costText,
  feeText,
  availableText,
  quoteSymbol,
  availableSymbol,
}: {
  dir: PreviewDirectionId;
  theme: PreviewTheme;
  costText: string;
  feeText: string;
  availableText: string;
  quoteSymbol: string;
  availableSymbol: string;
}) {
  const [advancedOpen, setAdvancedOpen] = useState(false);

  return (
    <div className="space-y-2 border-t border-border pt-2.5">
      {/* Reserved Advanced slot for future fields (TIF, stop-limit, reduce-only) */}
      <div>
        <button
          type="button"
          onClick={() => setAdvancedOpen((v) => !v)}
          aria-expanded={advancedOpen}
          className="dp-focus dp-radius-sm flex w-full items-center justify-between py-0.5 text-[11px] font-medium text-muted-foreground transition-colors hover:text-foreground"
        >
          <span>Advanced</span>
          <ChevronDown
            className={cn("size-3.5 transition-transform", advancedOpen && "rotate-180")}
            aria-hidden
          />
        </button>
        {advancedOpen ? (
          <div className="dp-radius-sm mt-1.5 flex items-center justify-between border border-dashed border-border bg-elevated px-2.5 py-1.5 text-[11px] text-muted-foreground">
            <span>Time in force</span>
            <span className="dp-mono font-medium text-foreground">GTC</span>
          </div>
        ) : null}
      </div>

      <div className="space-y-1 text-[12px]">
        <div className="flex items-center justify-between">
          <span className="text-muted-foreground">Cost</span>
          <span className="dp-mono font-semibold text-foreground">
            {costText} {quoteSymbol}
          </span>
        </div>
        <div className="flex items-center justify-between text-[11px]">
          <span className="inline-flex items-center gap-1 text-muted-foreground">
            <span>Fee</span>
            <Tooltip>
              <TooltipTrigger asChild>
                <button
                  type="button"
                  aria-label="Fee schedule"
                  className="dp-focus rounded text-muted-foreground hover:text-foreground"
                >
                  <Info className="size-3" />
                </button>
              </TooltipTrigger>
              <TooltipContent
                data-dp-dir={dir}
                data-dp-theme={theme}
                className="dp-root border border-border bg-popover text-popover-foreground"
              >
                Maker 0.10% · Taker 0.10%
              </TooltipContent>
            </Tooltip>
          </span>
          <span className="dp-mono text-muted-foreground">
            {feeText} {quoteSymbol}
          </span>
        </div>
        <div className="flex items-center justify-between text-[11px]">
          <span className="text-muted-foreground">Available</span>
          <span className="dp-mono font-medium text-foreground">
            {availableText} {availableSymbol}
          </span>
        </div>
      </div>
    </div>
  );
}

export function EmptyState({
  message,
  actionLabel,
  onAction,
}: {
  message: string;
  actionLabel: string;
  onAction: () => void;
}) {
  return (
    <div className="flex h-full min-h-[120px] flex-col items-center justify-center gap-2 px-4 py-6 text-center">
      <Inbox className="size-4 text-muted-foreground" aria-hidden />
      <span className="text-[12px] text-muted-foreground">{message}</span>
      <button
        type="button"
        onClick={onAction}
        className="dp-focus dp-outline-btn h-7 px-3 text-[12px] font-medium"
      >
        {actionLabel}
      </button>
    </div>
  );
}

export function LoadingSkeleton({ rows = 6 }: { rows?: number }) {
  return (
    <div
      aria-label="Loading"
      className="flex h-full flex-col justify-center gap-2 p-3"
    >
      {Array.from({ length: rows }).map((_, i) => (
        <div
          key={i}
          className="dp-skel h-4"
          style={{ width: `${72 + ((i * 11) % 26)}%` }}
        />
      ))}
    </div>
  );
}

export function ErrorState({
  message,
  actionLabel = "Retry",
  onAction,
}: {
  message: string;
  actionLabel?: string;
  onAction: () => void;
}) {
  return (
    <div
      role="alert"
      className="flex h-full min-h-[120px] flex-col items-center justify-center gap-2 px-4 py-6 text-center"
    >
      <AlertTriangle className="size-4 text-sell" aria-hidden />
      <span className="text-[12px] text-foreground">{message}</span>
      <button
        type="button"
        onClick={onAction}
        className="dp-focus dp-outline-btn inline-flex h-7 items-center gap-1.5 px-3 text-[12px] font-medium"
      >
        <RefreshCw className="size-3" aria-hidden />
        <span>{actionLabel}</span>
      </button>
    </div>
  );
}

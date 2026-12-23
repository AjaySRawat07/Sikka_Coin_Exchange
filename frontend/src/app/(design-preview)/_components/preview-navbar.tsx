"use client";

import Link from "next/link";
import {
  ArrowLeftRight,
  FlaskConical,
  Hexagon,
  Moon,
  ShieldCheck,
  Sun,
  Wifi,
  WifiOff,
} from "lucide-react";
import { cn } from "cn";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { MOCK_BALANCES } from "../_lib/mock-data";
import type {
  FeedState,
  PreviewDirectionId,
  PreviewMode,
  PreviewTheme,
} from "../_lib/preview-config";
import { PreviewCommandPalette } from "./preview-command-palette";

export function PreviewNavbar({
  dir,
  theme,
  mode,
  feedState = "live",
  variant,
  clean,
  onToggleTheme,
  onToggleMode,
  onSelectPair,
}: {
  dir: PreviewDirectionId;
  theme: PreviewTheme;
  mode: PreviewMode;
  feedState?: FeedState;
  variant: "landing" | "trade";
  clean: boolean;
  onToggleTheme: () => void;
  onToggleMode: () => void;
  onSelectPair?: (base: string) => void;
}) {
  const balance = MOCK_BALANCES[mode];
  const isDemo = mode === "DEMO";
  const isLive = feedState === "live";
  const query = `?theme=${theme}&mode=${mode.toLowerCase()}${clean ? "&clean=1" : ""}`;

  const landingHref = `/design-preview/${dir}/landing${query}`;
  const tradeHref = `/design-preview/${dir}/trade${query}`;

  return (
    <header className="sticky top-0 z-40 w-full shrink-0 border-b border-border bg-surface">
      {/* Unmistakable thin 2px top-edge tint in active mode color (no text banner) */}
      <div
        aria-hidden
        className="h-[2px] w-full"
        style={{
          backgroundColor: isDemo ? "var(--dp-demo)" : "var(--dp-spot)",
        }}
      />

      <div className="mx-auto flex h-12 max-w-[1920px] items-center justify-between gap-2 px-3 sm:px-4">
        {/* Left: Brand mark + calm primary nav (Markets · Trade · Dashboard · Wallets + room for Insights) */}
        <div className="flex min-w-0 items-center gap-5">
          <Link
            href={landingHref}
            className="dp-focus dp-radius inline-flex shrink-0 items-center gap-2 py-1"
          >
            <span
              className="dp-radius-sm flex size-7 items-center justify-center border"
              style={{
                backgroundColor: "var(--dp-brand-tint)",
                borderColor: "var(--dp-brand-border)",
                color: "var(--primary)",
              }}
            >
              <Hexagon className="size-4" strokeWidth={2.2} aria-hidden />
            </span>
            <span className="text-[14px] font-semibold tracking-tight text-foreground">
              SIKKA
            </span>
          </Link>

          <nav aria-label="Primary" className="hidden items-center gap-1 md:flex">
            <Link
              href={landingHref}
              className={cn(
                "dp-focus dp-radius px-3 py-1.5 text-[12px] font-medium transition-colors",
                variant === "landing"
                  ? "bg-elevated font-semibold text-primary"
                  : "text-muted-foreground hover:bg-elevated hover:text-foreground",
              )}
            >
              Markets
            </Link>
            <Link
              href={tradeHref}
              className={cn(
                "dp-focus dp-radius px-3 py-1.5 text-[12px] font-medium transition-colors",
                variant === "trade"
                  ? "bg-elevated font-semibold text-primary"
                  : "text-muted-foreground hover:bg-elevated hover:text-foreground",
              )}
            >
              Trade
            </Link>
            {(["Dashboard", "Wallets"] as const).map((label) => (
              <Tooltip key={label}>
                <TooltipTrigger asChild>
                  <span className="dp-radius cursor-default px-3 py-1.5 text-[12px] font-medium text-muted-foreground">
                    {label}
                  </span>
                </TooltipTrigger>
                <TooltipContent
                  data-dp-dir={dir}
                  data-dp-theme={theme}
                  className="dp-root border border-border bg-popover text-popover-foreground"
                >
                  Round 2 screen
                </TooltipContent>
              </Tooltip>
            ))}
            {/* Architectural room reserved here for future Insights item */}
          </nav>
        </div>

        {/* Right: Search, Persistent Mode Pill, Honest Feed Badge (Trade), Theme Toggle */}
        <div className="flex min-w-0 items-center gap-1.5 sm:gap-2">
          <PreviewCommandPalette
            dir={dir}
            theme={theme}
            mode={mode}
            onSelectPair={onSelectPair}
          />

          <Tooltip>
            <TooltipTrigger asChild>
              <button
                type="button"
                onClick={onToggleMode}
                aria-label={`Switch account mode, currently ${isDemo ? "Demo" : "Spot"}`}
                className="dp-focus dp-radius inline-flex h-8 min-w-0 items-center gap-1.5 border px-2 text-[12px] font-semibold transition-colors sm:px-2.5"
                style={{
                  backgroundColor: isDemo
                    ? "var(--dp-demo-tint)"
                    : "var(--dp-spot-tint)",
                  borderColor: isDemo
                    ? "var(--dp-demo-border)"
                    : "var(--dp-spot-border)",
                  color: isDemo ? "var(--dp-demo)" : "var(--dp-spot)",
                }}
              >
                {isDemo ? (
                  <FlaskConical className="size-3.5 shrink-0" aria-hidden />
                ) : (
                  <ShieldCheck className="size-3.5 shrink-0" aria-hidden />
                )}
                <span>{isDemo ? "DEMO" : "SPOT"}</span>
                {variant === "trade" ? (
                  <span className="dp-mono hidden border-l border-current/25 pl-1.5 text-foreground sm:inline">
                    {balance.totalLabel}
                  </span>
                ) : null}
                <ArrowLeftRight
                  className="hidden size-3 shrink-0 opacity-75 sm:inline"
                  aria-hidden
                />
              </button>
            </TooltipTrigger>
            <TooltipContent
              data-dp-dir={dir}
              data-dp-theme={theme}
              className="dp-root border border-border bg-popover text-popover-foreground"
            >
              {isDemo
                ? "Virtual VUSD sandbox · click for Spot"
                : "Simulated USDT spot · click for Demo"}
            </TooltipContent>
          </Tooltip>

          {variant === "trade" ? (
            <Tooltip>
              <TooltipTrigger asChild>
                <span
                  className={cn(
                    "dp-radius hidden h-8 items-center gap-1.5 border border-border bg-elevated px-2 text-[11px] font-medium xl:inline-flex",
                    isLive ? "text-buy" : "text-sell",
                  )}
                  aria-label={isLive ? "Market feed live" : "Market feed offline"}
                >
                  {isLive ? (
                    <Wifi className="size-3" aria-hidden />
                  ) : (
                    <WifiOff className="size-3" aria-hidden />
                  )}
                  <span>{isLive ? "Live" : "Offline"}</span>
                </span>
              </TooltipTrigger>
              <TooltipContent
                data-dp-dir={dir}
                data-dp-theme={theme}
                className="dp-root border border-border bg-popover text-popover-foreground"
              >
                {isLive ? "Stream connected" : "Disconnected · retrying"}
              </TooltipContent>
            </Tooltip>
          ) : (
            <Link
              href={tradeHref}
              className="dp-focus dp-radius hidden h-8 items-center bg-primary px-3 text-[12px] font-semibold text-primary-foreground transition-opacity hover:opacity-90 sm:inline-flex"
            >
              Start Demo
            </Link>
          )}

          <button
            type="button"
            onClick={onToggleTheme}
            aria-label={
              theme === "dark" ? "Switch to light theme" : "Switch to dark theme"
            }
            className="dp-focus dp-outline-btn inline-flex size-8 shrink-0 items-center justify-center text-muted-foreground transition-colors hover:text-foreground"
          >
            {theme === "dark" ? (
              <Sun className="size-3.5" aria-hidden />
            ) : (
              <Moon className="size-3.5" aria-hidden />
            )}
          </button>
        </div>
      </div>
    </header>
  );
}

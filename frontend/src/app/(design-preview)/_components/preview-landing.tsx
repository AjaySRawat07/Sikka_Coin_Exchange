"use client";

import dynamic from "next/dynamic";
import Link from "next/link";
import { motion } from "motion/react";
import {
  ArrowRight,
  BookOpen,
  Coins,
  Layers,
  UserPlus,
} from "lucide-react";
import { cn } from "cn";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { formatGroupedDecimal, toDecimal } from "@/lib/decimal";
import {
  MOCK_MARKETS,
  buildSparkline,
  midAtTick,
  type MockMarketPair,
} from "../_lib/mock-data";
import {
  PREVIEW_DIRECTIONS,
  type PreviewDirectionId,
  type PreviewMode,
  type PreviewTheme,
} from "../_lib/preview-config";
import { useAutoTick } from "../_lib/preview-hooks";
import { PreviewNavbar } from "./preview-navbar";
import { PreviewShell } from "./preview-shell";
import { LoadingSkeleton, PriceCell } from "./primitives/ui-primitives";

const DynamicLiveTerminalPreview = dynamic(
  () =>
    import("./landing/live-terminal-preview").then(
      (mod) => mod.LiveTerminalPreview,
    ),
  {
    ssr: false,
    loading: () => (
      <div className="dp-radius h-[338px] border border-border bg-surface">
        <LoadingSkeleton rows={7} />
      </div>
    ),
  },
);

const FEATURE_TILES = [
  {
    code: "01",
    title: "Live Order Books",
    icon: BookOpen,
    tooltip: "Real-time depth and price-time matching across eight crypto pairs.",
  },
  {
    code: "02",
    title: "Virtual Funds Only",
    icon: Coins,
    tooltip: "Paper trading with simulated balances and zero real money.",
  },
  {
    code: "03",
    title: "Demo & Spot Modes",
    icon: Layers,
    tooltip: "Isolated practice and spot wallets with instant switching.",
  },
] as const;

function MiniSparkline({ market, isUp }: { market: MockMarketPair; isUp: boolean }) {
  const pts = buildSparkline(market, 24);
  const min = Math.min(...pts);
  const max = Math.max(...pts);
  const span = Math.max(1, max - min);
  const d = pts
    .map((v, i) => {
      const x = (i / (pts.length - 1)) * 76;
      const y = 22 - ((v - min) / span) * 18;
      return `${i === 0 ? "M" : "L"}${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(" ");

  return (
    <svg width="76" height="24" viewBox="0 0 76 24" aria-hidden className="shrink-0">
      <path
        d={d}
        fill="none"
        stroke={isUp ? "var(--buy)" : "var(--sell)"}
        strokeWidth="1.6"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function TickerStrip({
  dir,
  mode,
  theme,
  clean,
  withSparkline = false,
}: {
  dir: PreviewDirectionId;
  mode: PreviewMode;
  theme: PreviewTheme;
  clean: boolean;
  withSparkline?: boolean;
}) {
  const quote = mode === "DEMO" ? "VUSD" : "USDT";
  const flagship = MOCK_MARKETS.slice(0, 4);
  const tradeHref = `/design-preview/${dir}/trade?theme=${theme}&mode=${mode.toLowerCase()}${clean ? "&clean=1" : ""}`;

  return (
    <section aria-label="Live markets" className="border-t border-border bg-surface">
      <div className="mx-auto max-w-[1280px] px-4 py-4">
        <div
          className={cn(
            "grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4",
            dir === "a" && "gap-px overflow-hidden border border-border bg-border dp-radius",
          )}
        >
          {flagship.map((m) => {
            const pct = toDecimal(m.changePct24h);
            const isUp = pct ? pct.gte(0) : true;
            return (
              <Link
                key={m.base}
                href={tradeHref}
                className={cn(
                  "dp-focus flex items-center justify-between gap-3 bg-surface px-4 py-3 transition-colors hover:bg-elevated",
                  dir !== "a" && "dp-radius border border-border",
                )}
              >
                <div className="min-w-0">
                  <p className="dp-mono text-[12px] font-semibold text-foreground">
                    {m.base} / {quote}
                  </p>
                  <p className="text-[11px] text-muted-foreground">{m.name}</p>
                </div>

                {withSparkline ? (
                  <div className="hidden xl:block">
                    <MiniSparkline market={m} isUp={isUp} />
                  </div>
                ) : null}

                <div className="dp-mono text-right">
                  <p className="text-[14px] font-semibold text-foreground">
                    ${formatGroupedDecimal(m.price, m.tickDecimals)}
                  </p>
                  <PriceCell
                    value={m.changePct24h}
                    delta={`${m.changePct24h}%`}
                    direction={isUp ? "up" : "down"}
                    size="sm"
                  />
                </div>
              </Link>
            );
          })}
        </div>
      </div>
    </section>
  );
}

/** Direction C: Ruled live market ledger table with sparklines */
function RuledMarketTable({
  tradeHref,
  quote,
}: {
  tradeHref: string;
  quote: string;
}) {
  const tickSeq = useAutoTick(true, 2800);
  const list = MOCK_MARKETS.slice(0, 6);

  return (
    <div className="dp-radius overflow-x-auto border border-border bg-surface">
      <table className="w-full border-collapse text-left text-[14px]">
        <thead>
          <tr className="border-b border-border text-[11px] font-medium text-muted-foreground">
            <th className="px-4 py-2.5 font-medium">Market</th>
            <th className="px-4 py-2.5 text-right font-medium">Last</th>
            <th className="px-4 py-2.5 text-right font-medium">24h</th>
            <th className="hidden px-4 py-2.5 text-right font-medium md:table-cell">
              Range
            </th>
            <th className="hidden px-4 py-2.5 text-right font-medium sm:table-cell">
              Trend
            </th>
            <th className="px-4 py-2.5 text-right font-medium">Action</th>
          </tr>
        </thead>
        <tbody className="dp-mono divide-y divide-border">
          {list.map((m, idx) => {
            const pct = toDecimal(m.changePct24h);
            const isUp = pct ? pct.gte(0) : true;
            const livePrice =
              idx === 0
                ? formatGroupedDecimal(midAtTick(m, tickSeq), m.tickDecimals)
                : formatGroupedDecimal(m.price, m.tickDecimals);

            return (
              <tr key={m.base} className="transition-colors hover:bg-elevated">
                <td className="px-4 py-3">
                  <span className="font-semibold text-foreground">
                    {m.base} / {quote}
                  </span>
                  <span className="ml-2 font-sans text-[12px] text-muted-foreground">
                    {m.name}
                  </span>
                </td>
                <td className="px-4 py-3 text-right font-semibold text-foreground">
                  ${livePrice}
                </td>
                <td className="px-4 py-3 text-right">
                  <PriceCell
                    value={m.changePct24h}
                    delta={`${m.changePct24h}%`}
                    direction={isUp ? "up" : "down"}
                    size="sm"
                  />
                </td>
                <td className="hidden px-4 py-3 text-right text-[12px] text-muted-foreground md:table-cell">
                  {formatGroupedDecimal(m.low24h, m.tickDecimals)} –{" "}
                  {formatGroupedDecimal(m.high24h, m.tickDecimals)}
                </td>
                <td className="hidden px-4 py-3 text-right sm:table-cell">
                  <div className="inline-flex justify-end">
                    <MiniSparkline market={m} isUp={isUp} />
                  </div>
                </td>
                <td className="px-4 py-3 text-right">
                  <Link
                    href={tradeHref}
                    className="dp-focus dp-outline-btn inline-flex h-7 items-center px-3 font-sans text-[12px] font-medium"
                  >
                    Trade
                  </Link>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

export function PreviewLanding({ dir }: { dir: PreviewDirectionId }) {
  const meta = PREVIEW_DIRECTIONS[dir];

  return (
    <PreviewShell dir={dir} screen="landing">
      {({ theme, mode, feedState, clean, toggleTheme, toggleMode }) => {
        const quote = mode === "DEMO" ? "VUSD" : "USDT";
        const tradeHref = `/design-preview/${dir}/trade?theme=${theme}&mode=${mode.toLowerCase()}${clean ? "&clean=1" : ""}`;

        return (
          <>
            <PreviewNavbar
              dir={dir}
              theme={theme}
              mode={mode}
              feedState={feedState}
              variant="landing"
              clean={clean}
              onToggleTheme={toggleTheme}
              onToggleMode={toggleMode}
            />

            <main className="flex flex-1 flex-col justify-between">
              <section className="dp-hero-spot flex flex-1 items-center py-10 sm:py-14">
                <div className="mx-auto w-full max-w-[1280px] px-4">
                  {dir === "a" ? (
                    /* Direction A: Centered headline over full-width live terminal preview */
                    <motion.div
                      initial={{ opacity: 0, y: 8 }}
                      animate={{ opacity: 1, y: 0 }}
                      transition={{ duration: 0.18, ease: "easeOut" }}
                      className="space-y-8"
                    >
                      <div className="mx-auto max-w-2xl text-center">
                        <h1 className="text-[36px] font-semibold leading-[1.1] tracking-tight text-foreground sm:text-[44px]">
                          {meta.landingHeadline}
                        </h1>
                        <p className="mx-auto mt-3 max-w-lg text-[16px] font-normal text-muted-foreground">
                          Practice live crypto order books with virtual funds and
                          instant fills.
                        </p>

                        <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
                          <Link
                            href={tradeHref}
                            className="dp-focus dp-radius inline-flex h-11 items-center gap-2 bg-primary px-6 text-[14px] font-semibold text-primary-foreground transition-opacity hover:opacity-90"
                          >
                            <span>Start Demo</span>
                            <ArrowRight className="size-4" aria-hidden />
                          </Link>
                          <Link
                            href={tradeHref}
                            className="dp-focus dp-outline-btn inline-flex h-11 items-center gap-2 px-6 text-[14px] font-medium transition-colors"
                          >
                            <UserPlus className="size-4" aria-hidden />
                            <span>Create Account</span>
                          </Link>
                        </div>
                      </div>

                      {/* Show, don't tell: Full-width live terminal desk */}
                      <DynamicLiveTerminalPreview
                        dir={dir}
                        theme={theme}
                        mode={mode}
                        variant="full"
                      />

                      {/* 3 Zero-body feature tiles */}
                      <div className="dp-radius grid grid-cols-1 gap-px overflow-hidden border border-border bg-border sm:grid-cols-3">
                        {FEATURE_TILES.map((tile) => {
                          const Icon = tile.icon;
                          return (
                            <Tooltip key={tile.title}>
                              <TooltipTrigger asChild>
                                <div
                                  tabIndex={0}
                                  className="dp-focus flex items-center justify-center gap-2.5 bg-surface px-4 py-3.5 text-[14px] font-medium text-foreground transition-colors hover:bg-elevated"
                                >
                                  <Icon
                                    className="size-4 shrink-0 text-primary"
                                    aria-hidden
                                  />
                                  <span>{tile.title}</span>
                                </div>
                              </TooltipTrigger>
                              <TooltipContent
                                data-dp-dir={dir}
                                data-dp-theme={theme}
                                className="dp-root border border-border bg-popover text-popover-foreground"
                              >
                                {tile.tooltip}
                              </TooltipContent>
                            </Tooltip>
                          );
                        })}
                      </div>
                    </motion.div>
                  ) : dir === "b" ? (
                    /* Direction B: Asymmetric split — copy left, live Book + Ticket cards right */
                    <motion.div
                      initial={{ opacity: 0, y: 8 }}
                      animate={{ opacity: 1, y: 0 }}
                      transition={{ duration: 0.18, ease: "easeOut" }}
                      className="grid items-center gap-8 lg:grid-cols-[0.95fr_1.05fr]"
                    >
                      <div className="space-y-6">
                        <div>
                          <h1 className="text-[36px] font-semibold leading-[1.1] tracking-tight text-foreground sm:text-[44px]">
                            {meta.landingHeadline}
                          </h1>
                          <p className="mt-3 max-w-md text-[16px] font-normal text-muted-foreground">
                            Practice live crypto order books with virtual funds
                            and instant fills.
                          </p>
                        </div>

                        <div className="flex flex-wrap items-center gap-3">
                          <Link
                            href={tradeHref}
                            className="dp-focus dp-radius inline-flex h-11 items-center gap-2 bg-primary px-6 text-[14px] font-semibold text-primary-foreground transition-opacity hover:opacity-90"
                          >
                            <span>Start Demo</span>
                            <ArrowRight className="size-4" aria-hidden />
                          </Link>
                          <Link
                            href={tradeHref}
                            className="dp-focus dp-outline-btn inline-flex h-11 items-center gap-2 px-6 text-[14px] font-medium transition-colors"
                          >
                            <UserPlus className="size-4" aria-hidden />
                            <span>Create Account</span>
                          </Link>
                        </div>

                        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
                          {FEATURE_TILES.map((tile) => {
                            const Icon = tile.icon;
                            return (
                              <Tooltip key={tile.title}>
                                <TooltipTrigger asChild>
                                  <div
                                    tabIndex={0}
                                    className="dp-focus dp-radius flex items-center gap-2.5 border border-border bg-surface px-3 py-3 text-[12px] font-medium text-foreground transition-colors hover:bg-elevated"
                                  >
                                    <span
                                      className="dp-radius-sm flex size-7 shrink-0 items-center justify-center"
                                      style={{
                                        backgroundColor: "var(--dp-brand-tint)",
                                        color: "var(--primary)",
                                      }}
                                    >
                                      <Icon className="size-3.5" aria-hidden />
                                    </span>
                                    <span>{tile.title}</span>
                                  </div>
                                </TooltipTrigger>
                                <TooltipContent
                                  data-dp-dir={dir}
                                  data-dp-theme={theme}
                                  className="dp-root border border-border bg-popover text-popover-foreground"
                                >
                                  {tile.tooltip}
                                </TooltipContent>
                              </Tooltip>
                            );
                          })}
                        </div>
                      </div>

                      <DynamicLiveTerminalPreview
                        dir={dir}
                        theme={theme}
                        mode={mode}
                        variant="split"
                      />
                    </motion.div>
                  ) : (
                    /* Direction C: Editorial headline + ruled live market ledger table + numbered tiles */
                    <motion.div
                      initial={{ opacity: 0, y: 8 }}
                      animate={{ opacity: 1, y: 0 }}
                      transition={{ duration: 0.18, ease: "easeOut" }}
                      className="space-y-8"
                    >
                      <div className="flex flex-col justify-between gap-6 border-l-2 border-primary pl-5 lg:flex-row lg:items-end">
                        <div className="max-w-xl">
                          <h1 className="text-[36px] font-semibold leading-[1.1] tracking-tight text-foreground sm:text-[44px]">
                            {meta.landingHeadline}
                          </h1>
                          <p className="mt-3 text-[16px] font-normal text-muted-foreground">
                            Practice live crypto order books with virtual funds
                            and instant fills.
                          </p>
                        </div>

                        <div className="flex shrink-0 flex-wrap items-center gap-3">
                          <Link
                            href={tradeHref}
                            className="dp-focus dp-radius inline-flex h-11 items-center gap-2 bg-primary px-6 text-[14px] font-semibold text-primary-foreground transition-opacity hover:opacity-90"
                          >
                            <span>Start Demo</span>
                            <ArrowRight className="size-4" aria-hidden />
                          </Link>
                          <Link
                            href={tradeHref}
                            className="dp-focus dp-outline-btn inline-flex h-11 items-center gap-2 px-6 text-[14px] font-medium transition-colors"
                          >
                            <UserPlus className="size-4" aria-hidden />
                            <span>Create Account</span>
                          </Link>
                        </div>
                      </div>

                      <RuledMarketTable tradeHref={tradeHref} quote={quote} />

                      <div className="grid grid-cols-1 border-y border-border sm:grid-cols-3 sm:divide-x sm:divide-border">
                        {FEATURE_TILES.map((tile) => {
                          const Icon = tile.icon;
                          return (
                            <Tooltip key={tile.title}>
                              <TooltipTrigger asChild>
                                <div
                                  tabIndex={0}
                                  className="dp-focus flex items-center justify-between gap-3 bg-surface px-5 py-4 transition-colors hover:bg-elevated"
                                >
                                  <div className="flex items-center gap-3">
                                    <span className="dp-mono text-[12px] font-medium text-primary">
                                      {tile.code}
                                    </span>
                                    <span className="text-[14px] font-medium text-foreground">
                                      {tile.title}
                                    </span>
                                  </div>
                                  <Icon
                                    className="size-4 shrink-0 text-muted-foreground"
                                    aria-hidden
                                  />
                                </div>
                              </TooltipTrigger>
                              <TooltipContent
                                data-dp-dir={dir}
                                data-dp-theme={theme}
                                className="dp-root border border-border bg-popover text-popover-foreground"
                              >
                                {tile.tooltip}
                              </TooltipContent>
                            </Tooltip>
                          );
                        })}
                      </div>
                    </motion.div>
                  )}
                </div>
              </section>

              {dir !== "c" ? (
                <TickerStrip
                  dir={dir}
                  mode={mode}
                  theme={theme}
                  clean={clean}
                  withSparkline={dir === "b"}
                />
              ) : null}
            </main>

            <footer className="border-t border-border bg-background py-3.5 text-center text-[12px] text-muted-foreground">
              Sikka Exchange · Paper Trading
            </footer>
          </>
        );
      }}
    </PreviewShell>
  );
}

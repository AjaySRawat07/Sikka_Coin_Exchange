"use client";

import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { ChevronDown, Sparkles } from "lucide-react";
import { cn } from "cn";
import { aiApi } from "@/lib/api-client";

export function AiMarketBriefBar({ symbol }: { symbol: string }) {
  const normalized = symbol.trim().toUpperCase();
  const [expanded, setExpanded] = useState(false);

  const briefQuery = useQuery({
    queryKey: ["ai-market-brief", normalized],
    queryFn: () => aiApi.getMarketBrief(normalized),
    staleTime: 60_000,
    refetchInterval: 120_000,
    retry: 0,
  });

  if (briefQuery.isError) {
    return null;
  }

  if (briefQuery.isLoading || !briefQuery.data) {
    return (
      <div
        aria-label="Loading market brief"
        className="flex h-7 items-center gap-2 border-b border-border bg-secondary/30 px-3 text-[11px] text-muted-foreground"
      >
        <Sparkles className="size-3 animate-pulse text-buy" />
        <span>Loading market brief...</span>
      </div>
    );
  }

  const { summary, snapshot, aiMeta } = briefQuery.data;
  const badgeLabel = aiMeta.cached
    ? "Cached · 15m"
    : aiMeta.source === "llm"
      ? "AI"
      : "Metrics";

  return (
    <div className="relative border-b border-border bg-secondary/30">
      <button
        type="button"
        onClick={() => setExpanded((prev) => !prev)}
        aria-expanded={expanded}
        className="flex h-7 w-full items-center justify-between gap-2 px-3 text-left text-[11px] transition-colors hover:bg-secondary/50"
      >
        <span className="flex min-w-0 items-center gap-1.5 truncate">
          <Sparkles className="size-3 shrink-0 text-buy" />
          <span className="truncate text-foreground">{summary}</span>
        </span>
        <span className="flex shrink-0 items-center gap-1.5">
          <span className="rounded bg-buy/12 px-1.5 py-0.5 font-mono text-[9px] font-semibold text-buy">
            {badgeLabel}
          </span>
          <ChevronDown
            className={cn(
              "size-3 text-muted-foreground transition-transform",
              expanded && "rotate-180",
            )}
          />
        </span>
      </button>

      {expanded ? (
        <div
          role="region"
          aria-label="Market brief snapshot"
          className="grid grid-cols-3 gap-2 border-t border-border bg-surface px-3 py-2 font-mono text-[10px] tabular-nums"
        >
          <div>
            <span className="block font-sans text-muted-foreground">24h Change</span>
            <span className="font-semibold text-foreground">
              {snapshot.change24hPct !== null ? `${snapshot.change24hPct}%` : "--"}
            </span>
          </div>
          <div>
            <span className="block font-sans text-muted-foreground">Spread</span>
            <span className="font-semibold text-foreground">
              {snapshot.spreadBps !== null ? `${snapshot.spreadBps} bps` : "--"}
            </span>
          </div>
          <div>
            <span className="block font-sans text-muted-foreground">Top-10 Depth</span>
            <span className="font-semibold text-foreground">
              {snapshot.bidDepthSharePct}% Bid / {snapshot.askDepthSharePct}% Ask
            </span>
          </div>
        </div>
      ) : null}
    </div>
  );
}

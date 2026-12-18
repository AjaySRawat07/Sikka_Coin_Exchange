"use client";

import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Loader2, Sparkles } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  aiApi,
  behaviorApi,
  formatApiError,
  type BehaviorCoachResponseDTO,
} from "@/lib/api-client";
import { useAccountModeStore } from "@/stores/account-mode-store";
import type { WalletScope } from "@/types/wallet";

export function BehaviorCoachCard() {
  const mode = useAccountModeStore((s) => s.mode);
  const [coachByScope, setCoachByScope] = useState<
    Partial<Record<WalletScope, BehaviorCoachResponseDTO>>
  >({});
  const [errorByScope, setErrorByScope] = useState<Partial<Record<WalletScope, string>>>({});
  const [loadingScope, setLoadingScope] = useState<WalletScope | null>(null);

  const profileQuery = useQuery({
    queryKey: ["behavior-profile", mode],
    queryFn: () => behaviorApi.getProfile(mode),
    staleTime: 30_000,
    retry: 0,
  });

  const activeCoach = coachByScope[mode] ?? null;
  const activeError = errorByScope[mode] ?? null;
  const profile = activeCoach?.profile ?? profileQuery.data?.profile ?? null;
  const isFetchingCoach = loadingScope === mode;

  async function handleRequestCoach() {
    setLoadingScope(mode);
    setErrorByScope((prev) => ({ ...prev, [mode]: undefined }));
    try {
      const res = await aiApi.getBehaviorCoach(mode);
      setCoachByScope((prev) => ({ ...prev, [mode]: res }));
    } catch (err) {
      setErrorByScope((prev) => ({
        ...prev,
        [mode]: formatApiError(err, "Behavior coach temporarily unavailable."),
      }));
    } finally {
      setLoadingScope(null);
    }
  }

  const badgeLabel = activeCoach
    ? activeCoach.aiMeta.cached
      ? "Cached"
      : activeCoach.aiMeta.source === "llm"
        ? "AI"
        : "Metrics"
    : profile && !profile.hasEnoughData
      ? `${profile.closedRoundTrips} / ${profile.minimumRequired}`
      : mode === "DEMO"
        ? "DEMO"
        : "SPOT";

  return (
    <div className="surface-panel rounded-lg p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Sparkles className="size-3.5 text-buy" />
          <h2 className="text-xs font-semibold text-foreground">
            Post-Trade Behavior Coach
          </h2>
          <span className="rounded bg-buy/12 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-buy">
            {badgeLabel}
          </span>
        </div>

        <Button
          type="button"
          size="sm"
          variant="outline"
          disabled={isFetchingCoach}
          onClick={() => void handleRequestCoach()}
          className="h-7 gap-1.5 rounded-md px-2.5 text-[11px] font-semibold"
        >
          {isFetchingCoach ? (
            <Loader2 className="size-3 animate-spin text-buy" />
          ) : (
            <Sparkles className="size-3 text-buy" />
          )}
          <span>Get Coach Prompt</span>
        </Button>
      </div>

      {/* Deterministic Stat Pills */}
      <div className="mt-3 grid grid-cols-2 gap-2 font-mono text-xs tabular-nums sm:grid-cols-4">
        <div className="rounded-md border border-border bg-secondary/40 px-2.5 py-1.5">
          <span className="block font-sans text-[10px] text-muted-foreground">Fills</span>
          <span className="font-semibold text-foreground">
            {profile ? profile.totalFills : "--"}
          </span>
        </div>
        <div className="rounded-md border border-border bg-secondary/40 px-2.5 py-1.5">
          <span className="block font-sans text-[10px] text-muted-foreground">Fee Drag</span>
          <span className="font-semibold text-foreground">
            {profile?.feeDragPct ? `${profile.feeDragPct}%` : "N/A"}
          </span>
        </div>
        <div className="rounded-md border border-border bg-secondary/40 px-2.5 py-1.5">
          <span className="block font-sans text-[10px] text-muted-foreground">Taker Share</span>
          <span className="font-semibold text-foreground">
            {profile?.takerSharePct ? `${profile.takerSharePct}%` : "N/A"}
          </span>
        </div>
        <div className="rounded-md border border-border bg-secondary/40 px-2.5 py-1.5">
          <span className="block font-sans text-[10px] text-muted-foreground">
            Post-Loss Ratio
          </span>
          <span className="font-semibold text-foreground">
            {profile?.postLossSizingRatio ? `${profile.postLossSizingRatio}x` : "N/A"}
          </span>
        </div>
      </div>

      {activeError ? (
        <p className="mt-2.5 text-xs text-sell">{activeError}</p>
      ) : activeCoach ? (
        <div className="mt-3 space-y-1.5 rounded-md border border-border bg-secondary/30 p-2.5 text-xs">
          {activeCoach.reflectionQuestion ? (
            <p className="font-semibold text-buy">{activeCoach.reflectionQuestion}</p>
          ) : null}
          <ul className="list-disc space-y-0.5 pl-4 text-muted-foreground">
            {activeCoach.observations.map((obs, idx) => (
              <li key={idx}>{obs}</li>
            ))}
          </ul>
        </div>
      ) : null}
    </div>
  );
}

"use client";

import { useState } from "react";
import { Loader2, Sparkles, X } from "lucide-react";
import { cn } from "cn";
import { aiApi, formatApiError, type OrderCheckResponseDTO } from "@/lib/api-client";

export function OrderHelperButton({
  marketSymbol,
  side,
  price,
  quantity,
  isAuthenticated,
}: {
  marketSymbol: string;
  side: "BUY" | "SELL";
  price: string;
  quantity: string;
  isAuthenticated: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState<OrderCheckResponseDTO | null>(null);
  const [errorText, setErrorText] = useState<string | null>(null);

  async function handleRunCheck() {
    setOpen(true);
    setErrorText(null);

    if (!isAuthenticated) {
      setResult(null);
      return;
    }

    const trimmedPrice = price.trim();
    const trimmedQty = quantity.trim();
    if (!trimmedPrice || !trimmedQty) {
      setResult(null);
      setErrorText("Enter price and amount first.");
      return;
    }

    setLoading(true);
    try {
      const res = await aiApi.checkOrder({
        marketSymbol,
        side,
        type: "LIMIT",
        price: trimmedPrice,
        quantity: trimmedQty,
      });
      setResult(res);
    } catch (err) {
      setResult(null);
      setErrorText(formatApiError(err, "Order check unavailable."));
    } finally {
      setLoading(false);
    }
  }

  const sourceBadge = result
    ? result.aiMeta.cached
      ? "Cached"
      : result.aiMeta.source === "llm"
        ? "AI"
        : "Check"
    : "Check";

  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-end">
        <button
          type="button"
          onClick={() => void handleRunCheck()}
          disabled={loading}
          className="inline-flex items-center gap-1 rounded border border-border bg-secondary/50 px-2 py-0.5 text-[10px] font-semibold text-muted-foreground transition-colors hover:border-buy/40 hover:text-buy disabled:opacity-50"
        >
          {loading ? (
            <Loader2 className="size-2.5 animate-spin text-buy" />
          ) : (
            <Sparkles className="size-2.5 text-buy" />
          )}
          <span>Check</span>
        </button>
      </div>

      {open ? (
        <div
          role="region"
          aria-label="Order check summary"
          className="space-y-1.5 rounded-md border border-border bg-secondary/40 p-2 text-[11px]"
        >
          <div className="flex items-center justify-between">
            <span
              className={cn(
                "rounded px-1.5 py-0.5 font-mono text-[9px] font-semibold",
                result && !result.metrics.valid
                  ? "bg-sell/15 text-sell"
                  : "bg-buy/15 text-buy",
              )}
            >
              {sourceBadge}
            </span>
            <button
              type="button"
              onClick={() => setOpen(false)}
              aria-label="Close order check"
              className="text-muted-foreground hover:text-foreground"
            >
              <X className="size-3" />
            </button>
          </div>

          {!isAuthenticated ? (
            <p className="text-muted-foreground">Sign in to run order check.</p>
          ) : loading ? (
            <p className="text-muted-foreground">Checking filters &amp; balance...</p>
          ) : errorText ? (
            <p className="text-sell">{errorText}</p>
          ) : result ? (
            <>
              <ul className="list-disc space-y-0.5 pl-3.5 text-foreground/95">
                {result.bullets.map((bullet, idx) => (
                  <li key={idx}>{bullet}</li>
                ))}
              </ul>
              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border pt-1 font-mono text-[10px] tabular-nums text-muted-foreground">
                <span>
                  Lock: {result.metrics.requiredLock} {result.metrics.lockedAsset}
                </span>
                <span>Fee: {result.metrics.estimatedTakerFee}</span>
                {result.metrics.distanceFromMidBps !== null ? (
                  <span>Mid: {result.metrics.distanceFromMidBps} bps</span>
                ) : null}
              </div>
            </>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

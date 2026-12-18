"use client";

import { Sparkles, X } from "lucide-react";
import { cn } from "cn";

export function PulseDot({
  tone = "emerald",
  className,
}: {
  tone?: "emerald" | "amber";
  className?: string;
}) {
  const pingColor = tone === "amber" ? "bg-amber-400" : "bg-buy";
  const coreColor = tone === "amber" ? "bg-amber-400" : "bg-buy";

  return (
    <span className={cn("relative inline-flex size-2.5 shrink-0", className)}>
      <span
        className={cn(
          "absolute inline-flex h-full w-full animate-ping rounded-full opacity-75",
          pingColor,
        )}
      />
      <span className={cn("relative inline-flex size-2.5 rounded-full", coreColor)} />
    </span>
  );
}

export function GuidedCoachPopup({
  stepLabel,
  title,
  caption,
  align = "right",
  onNext,
  nextLabel = "Next",
  onDismiss,
  className,
}: {
  stepLabel: string;
  title: string;
  caption: string;
  align?: "left" | "right" | "bottom";
  onNext?: () => void;
  nextLabel?: string;
  onDismiss: () => void;
  className?: string;
}) {
  return (
    <div
      role="status"
      className={cn(
        "z-50 w-60 max-w-[calc(100vw-24px)] rounded-lg border border-buy/40 bg-popover p-3 text-left shadow-2xl shadow-black/60 sm:w-64",
        align === "right" && "right-0 top-full mt-2",
        align === "left" && "left-0 top-full mt-2",
        align === "bottom" && "left-1/2 top-full mt-2 -translate-x-1/2",
        className,
      )}
    >
      <div className="mb-1.5 flex items-center justify-between gap-2">
        <span className="inline-flex items-center gap-1.5 rounded bg-buy/15 px-1.5 py-0.5 font-mono text-[10px] font-bold uppercase tracking-wider text-buy">
          <Sparkles className="size-2.5 animate-pulse" />
          {stepLabel}
        </span>
        <button
          type="button"
          onClick={onDismiss}
          aria-label="Dismiss guide"
          className="rounded p-0.5 text-muted-foreground transition-colors hover:text-foreground"
        >
          <X className="size-3.5" />
        </button>
      </div>
      <p className="text-xs font-semibold text-foreground">{title}</p>
      <p className="mt-0.5 text-[11px] leading-snug text-muted-foreground">{caption}</p>
      <div className="mt-2.5 flex items-center justify-end gap-2">
        <button
          type="button"
          onClick={onDismiss}
          className="text-[11px] font-medium text-muted-foreground hover:text-foreground"
        >
          Skip
        </button>
        {onNext ? (
          <button
            type="button"
            onClick={onNext}
            className="rounded-md bg-buy px-2.5 py-1 text-[11px] font-bold text-primary-foreground transition-colors hover:bg-buy/90"
          >
            {nextLabel}
          </button>
        ) : null}
      </div>
    </div>
  );
}

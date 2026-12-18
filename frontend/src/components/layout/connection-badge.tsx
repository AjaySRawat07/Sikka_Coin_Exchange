"use client";

import { cn } from "cn";
import { useWsConnectionStatus } from "@/features/orderbook/use-market-stream";
import type { WsConnectionStatus } from "@/types/ws";

const STATUS_META: Record<
  WsConnectionStatus,
  { label: string; dotClass: string; textClass: string }
> = {
  connected: {
    label: "LIVE",
    dotClass: "bg-buy animate-pulse",
    textClass: "text-buy",
  },
  connecting: {
    label: "SYNC",
    dotClass: "bg-amber-400 animate-pulse",
    textClass: "text-amber-300",
  },
  reconnecting: {
    label: "RETRY",
    dotClass: "bg-amber-400 animate-pulse",
    textClass: "text-amber-300",
  },
  fallback: {
    label: "REST",
    dotClass: "bg-slate-400",
    textClass: "text-muted-foreground",
  },
  disconnected: {
    label: "IDLE",
    dotClass: "bg-slate-500",
    textClass: "text-muted-foreground",
  },
};

export function ConnectionBadge({ className }: { className?: string }) {
  const status = useWsConnectionStatus();
  const meta = STATUS_META[status];

  return (
    <span
      title={`Feed status: ${status}`}
      className={cn(
        "inline-flex items-center gap-1.5 rounded-md border border-border bg-secondary/60 px-2 py-1 font-mono text-[10px] font-semibold tracking-wider",
        meta.textClass,
        className,
      )}
    >
      <span className={cn("size-1.5 rounded-full", meta.dotClass)} />
      <span>{meta.label}</span>
    </span>
  );
}

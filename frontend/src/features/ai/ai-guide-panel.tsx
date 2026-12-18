"use client";

import { useState } from "react";
import { Bot, Loader2, Send, ShieldCheck, Sparkles } from "lucide-react";
import { cn } from "cn";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useAuthStore } from "@/features/auth/auth-store";
import type { OrderDraftSnapshot } from "@/features/orders/order-form";
import { aiApi, formatApiError } from "@/lib/api-client";
import { useAccountModeStore } from "@/stores/account-mode-store";
import { useGuestSandboxStore } from "@/stores/guest-sandbox-store";

const STARTER_CHIPS = [
  "Explain this chart & spread",
  "Check if my order size is valid",
  "What is a Limit vs Market order?",
  "Review my open orders",
] as const;

interface ChatTurn {
  id: string;
  role: "user" | "assistant";
  prompt?: string;
  bullets?: string[];
  toolsUsed?: string[];
  error?: boolean;
}

export function AiGuidePanel({
  symbol,
  orderDraft,
}: {
  symbol: string;
  orderDraft: OrderDraftSnapshot;
}) {
  const [input, setInput] = useState("");
  const [loading, setLoading] = useState(false);
  const [turns, setTurns] = useState<ChatTurn[]>([]);

  const isAuthenticated = useAuthStore((s) => s.isAuthenticated);
  const mode = useAccountModeStore((s) => s.mode);
  const guestBalances = useGuestSandboxStore((s) => s.balances);
  const guestOrders = useGuestSandboxStore((s) => s.orders);

  async function askCopilot(question: string) {
    const trimmed = question.trim();
    if (!trimmed || loading) return;

    const userTurnId = `u-${Date.now()}`;
    setTurns((prev) => [
      ...prev,
      { id: userTurnId, role: "user", prompt: trimmed },
    ]);
    setInput("");
    setLoading(true);

    try {
      const openGuestCount = guestOrders.filter((o) => o.status === "OPEN").length;
      const response = await aiApi.chat({
        message: trimmed,
        symbol,
        interval: "15m",
        scope: symbol.endsWith("_VUSD") ? "DEMO" : mode,
        orderDraft,
        ...(!isAuthenticated
          ? {
              guestContext: {
                balances: guestBalances,
                openOrdersCount: openGuestCount,
              },
            }
          : {}),
      });

      setTurns((prev) => [
        ...prev,
        {
          id: `a-${Date.now()}`,
          role: "assistant",
          bullets: response.bullets,
          toolsUsed: response.toolsUsed,
        },
      ]);
    } catch (error) {
      setTurns((prev) => [
        ...prev,
        {
          id: `err-${Date.now()}`,
          role: "assistant",
          bullets: [formatApiError(error, "AI Guide is temporarily unavailable.")],
          error: true,
        },
      ]);
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="flex h-full flex-col justify-between bg-surface p-3">
      {/* Header Badge: Suggestions-Only Read-Only Guard */}
      <div className="flex items-center justify-between border-b border-border pb-2">
        <div className="flex items-center gap-1.5 text-xs font-semibold text-foreground">
          <Sparkles className="size-3.5 text-buy" />
          <span>AI Guide</span>
        </div>
        <span className="inline-flex items-center gap-1 rounded bg-buy/12 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-buy">
          <ShieldCheck className="size-3" />
          READ-ONLY
        </span>
      </div>

      {/* Starter Chips + Concise Bullet Stream */}
      <div className="my-2 flex-1 space-y-2.5 overflow-y-auto pr-0.5">
        <div className="grid grid-cols-1 gap-1.5">
          {STARTER_CHIPS.map((chip) => (
            <button
              key={chip}
              type="button"
              disabled={loading}
              onClick={() => void askCopilot(chip)}
              className="rounded-md border border-border bg-secondary/50 px-2.5 py-1.5 text-left text-[11px] font-medium text-muted-foreground transition-colors hover:border-buy/40 hover:text-foreground disabled:opacity-50"
            >
              {chip}
            </button>
          ))}
        </div>

        {turns.map((turn) =>
          turn.role === "user" ? (
            <div
              key={turn.id}
              className="ml-6 rounded-lg bg-buy/15 px-2.5 py-1.5 text-[11px] font-medium text-foreground"
            >
              {turn.prompt}
            </div>
          ) : (
            <div
              key={turn.id}
              className={cn(
                "space-y-1.5 rounded-lg border p-2.5 text-[11px]",
                turn.error
                  ? "border-sell/30 bg-sell/10 text-sell"
                  : "border-border bg-secondary/40 text-foreground",
              )}
            >
              <div className="flex items-center justify-between text-[10px] text-muted-foreground">
                <span className="inline-flex items-center gap-1 font-semibold text-buy">
                  <Bot className="size-3" />
                  Suggestions
                </span>
                {turn.toolsUsed && turn.toolsUsed.length > 0 ? (
                  <span className="font-mono text-[9px]">
                    {turn.toolsUsed.length} tool{turn.toolsUsed.length > 1 ? "s" : ""}
                  </span>
                ) : null}
              </div>
              <ul className="space-y-1 pl-3 list-disc">
                {(turn.bullets ?? []).map((b, idx) => (
                  <li key={idx} className="leading-snug text-foreground/95">
                    {b}
                  </li>
                ))}
              </ul>
            </div>
          ),
        )}

        {loading ? (
          <div className="flex items-center gap-2 rounded-lg border border-border bg-secondary/30 px-2.5 py-2 text-[11px] text-muted-foreground">
            <Loader2 className="size-3.5 animate-spin text-buy" />
            <span>Reading live book &amp; signals...</span>
          </div>
        ) : null}
      </div>

      {/* Compact Ask Input */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void askCopilot(input);
        }}
        className="flex items-center gap-1.5 border-t border-border pt-2"
      >
        <Input
          type="text"
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder={`Ask about ${symbol.replace("_", "/")}...`}
          maxLength={400}
          className="h-8 flex-1 rounded-md border-border bg-secondary/60 px-2.5 text-xs"
        />
        <Button
          type="submit"
          size="icon"
          disabled={loading || input.trim().length < 2}
          aria-label="Send question to AI Guide"
          className="size-8 shrink-0 rounded-md bg-buy text-primary-foreground hover:bg-buy/90"
        >
          <Send className="size-3.5" />
        </Button>
      </form>
    </div>
  );
}

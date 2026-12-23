"use client";

import { useState, type ReactNode } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { MotionConfig } from "motion/react";
import { Activity, LayoutGrid, Moon, Sun } from "lucide-react";
import { cn } from "cn";
import {
  DIRECTION_LIST,
  PREVIEW_DIRECTIONS,
  type FeedState,
  type PreviewDirectionId,
  type PreviewMode,
  type PreviewTheme,
} from "../_lib/preview-config";
import type { PanelStatus } from "./terminal/terminal-parts";

export interface PreviewShellState {
  dir: PreviewDirectionId;
  theme: PreviewTheme;
  mode: PreviewMode;
  feedState: FeedState;
  panelStatus: PanelStatus;
  tickSeq: number;
  clean: boolean;
  setTheme: (next: PreviewTheme) => void;
  toggleTheme: () => void;
  setMode: (next: PreviewMode) => void;
  toggleMode: () => void;
  setFeedState: (next: FeedState) => void;
  setPanelStatus: (next: PanelStatus) => void;
  triggerTick: () => void;
}

export function PreviewShell({
  dir,
  screen,
  children,
}: {
  dir: PreviewDirectionId;
  screen: "landing" | "trade";
  children: (state: PreviewShellState) => ReactNode;
}) {
  const searchParams = useSearchParams();
  const meta = PREVIEW_DIRECTIONS[dir];

  const paramTheme = searchParams.get("theme");
  const initialTheme: PreviewTheme =
    paramTheme === "light" || paramTheme === "dark"
      ? paramTheme
      : meta.defaultTheme;

  const paramMode = searchParams.get("mode");
  const initialMode: PreviewMode =
    paramMode?.toLowerCase() === "standard" || paramMode?.toLowerCase() === "spot"
      ? "STANDARD"
      : "DEMO";

  const paramState = searchParams.get("state");
  const initialPanelStatus: PanelStatus =
    paramState === "loading" || paramState === "error" ? paramState : "ready";
  const initialFeedState: FeedState =
    paramState === "offline" ? "offline" : "live";

  const clean = searchParams.get("clean") === "1";

  const [theme, setTheme] = useState<PreviewTheme>(initialTheme);
  const [mode, setMode] = useState<PreviewMode>(initialMode);
  const [feedState, setFeedState] = useState<FeedState>(initialFeedState);
  const [panelStatus, setPanelStatus] = useState<PanelStatus>(initialPanelStatus);
  const [tickSeq, setTickSeq] = useState(0);

  const state: PreviewShellState = {
    dir,
    theme,
    mode,
    feedState,
    panelStatus,
    tickSeq,
    clean,
    setTheme,
    toggleTheme: () => setTheme((prev) => (prev === "dark" ? "light" : "dark")),
    setMode,
    toggleMode: () =>
      setMode((prev) => (prev === "DEMO" ? "STANDARD" : "DEMO")),
    setFeedState,
    setPanelStatus,
    triggerTick: () => setTickSeq((s) => s + 1),
  };

  return (
    <MotionConfig reducedMotion="user">
      <div
        className="dp-root flex min-h-screen flex-col overflow-x-clip bg-background text-foreground"
        data-dp-dir={dir}
        data-dp-theme={theme}
      >
        {children(state)}

        {/* Preview-only control dock (Tick, Loading/Error/Offline, Direction, Theme — omitted when ?clean=1) */}
        {!clean ? (
          <aside
            aria-label="Design preview controls"
            className="fixed bottom-16 right-3 z-40 hidden items-center gap-1.5 rounded-md border border-border bg-popover px-2.5 py-1.5 text-[11px] text-popover-foreground shadow-lg lg:bottom-3 lg:flex"
          >
            <Link
              href="/design-preview"
              className="dp-focus inline-flex items-center gap-1 rounded px-1.5 py-1 font-medium text-muted-foreground hover:bg-elevated hover:text-foreground"
            >
              <LayoutGrid className="size-3" aria-hidden />
              <span>Hub</span>
            </Link>

            <span className="h-3.5 w-px bg-border" />

            <div className="flex items-center gap-0.5">
              {DIRECTION_LIST.map((d) => (
                <Link
                  key={d.id}
                  href={`/design-preview/${d.id}/${screen}?theme=${theme}&mode=${mode.toLowerCase()}`}
                  className={cn(
                    "dp-focus rounded px-1.5 py-0.5 font-semibold transition-colors",
                    d.id === dir
                      ? "bg-primary text-primary-foreground"
                      : "text-muted-foreground hover:bg-elevated hover:text-foreground",
                  )}
                >
                  {d.code}
                </Link>
              ))}
            </div>

            <span className="h-3.5 w-px bg-border" />

            <div className="flex items-center gap-0.5">
              <Link
                href={`/design-preview/${dir}/landing?theme=${theme}&mode=${mode.toLowerCase()}`}
                className={cn(
                  "dp-focus rounded px-1.5 py-0.5 font-medium transition-colors",
                  screen === "landing"
                    ? "bg-elevated text-foreground"
                    : "text-muted-foreground hover:text-foreground",
                )}
              >
                Landing
              </Link>
              <Link
                href={`/design-preview/${dir}/trade?theme=${theme}&mode=${mode.toLowerCase()}`}
                className={cn(
                  "dp-focus rounded px-1.5 py-0.5 font-medium transition-colors",
                  screen === "trade"
                    ? "bg-elevated text-foreground"
                    : "text-muted-foreground hover:text-foreground",
                )}
              >
                Trade
              </Link>
            </div>

            {screen === "trade" ? (
              <>
                <span className="h-3.5 w-px bg-border" />
                <button
                  type="button"
                  onClick={state.triggerTick}
                  className="dp-focus inline-flex items-center gap-1 rounded px-1.5 py-0.5 font-medium text-primary hover:bg-elevated"
                >
                  <Activity className="size-3" aria-hidden />
                  <span>Tick</span>
                </button>
                <button
                  type="button"
                  onClick={() =>
                    setPanelStatus((s) =>
                      s === "ready" ? "loading" : s === "loading" ? "error" : "ready",
                    )
                  }
                  className="dp-focus rounded px-1.5 py-0.5 font-medium text-muted-foreground hover:bg-elevated hover:text-foreground"
                >
                  {panelStatus === "ready"
                    ? "Ready"
                    : panelStatus === "loading"
                      ? "Loading"
                      : "Error"}
                </button>
                <button
                  type="button"
                  onClick={() =>
                    setFeedState((f) => (f === "live" ? "offline" : "live"))
                  }
                  className={cn(
                    "dp-focus rounded px-1.5 py-0.5 font-medium hover:bg-elevated",
                    feedState === "live" ? "text-buy" : "text-sell",
                  )}
                >
                  {feedState === "live" ? "Live" : "Offline"}
                </button>
              </>
            ) : null}

            <span className="h-3.5 w-px bg-border" />

            <button
              type="button"
              onClick={state.toggleTheme}
              aria-label="Toggle dark and light theme"
              className="dp-focus inline-flex items-center gap-1 rounded px-1.5 py-0.5 font-medium text-muted-foreground hover:bg-elevated hover:text-foreground"
            >
              {theme === "dark" ? (
                <>
                  <Moon className="size-3" aria-hidden />
                  <span>Dark</span>
                </>
              ) : (
                <>
                  <Sun className="size-3" aria-hidden />
                  <span>Light</span>
                </>
              )}
            </button>
          </aside>
        ) : null}
      </div>
    </MotionConfig>
  );
}

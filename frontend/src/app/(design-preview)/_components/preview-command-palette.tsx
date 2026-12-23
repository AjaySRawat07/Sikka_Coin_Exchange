"use client";

import { useEffect, useState } from "react";
import { ArrowDownRight, ArrowUpRight, Search } from "lucide-react";
import { cn } from "cn";
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { formatGroupedDecimal, toDecimal } from "@/lib/decimal";
import { MOCK_MARKETS } from "../_lib/mock-data";
import type {
  PreviewDirectionId,
  PreviewMode,
  PreviewTheme,
} from "../_lib/preview-config";

export function PreviewCommandPalette({
  dir,
  theme,
  mode,
  onSelectPair,
}: {
  dir: PreviewDirectionId;
  theme: PreviewTheme;
  mode: PreviewMode;
  onSelectPair?: (base: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const quote = mode === "DEMO" ? "VUSD" : "USDT";

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        setOpen((prev) => !prev);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-label="Search markets"
        className="dp-focus dp-outline-btn inline-flex size-8 items-center justify-center transition-colors md:hidden"
      >
        <Search className="size-4 text-muted-foreground" />
      </button>

      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-label="Search markets"
        className="dp-focus dp-outline-btn hidden h-8 items-center gap-2 px-2.5 text-xs font-medium text-muted-foreground transition-colors hover:text-foreground md:inline-flex"
      >
        <Search className="size-3.5" />
        <span>Search</span>
        <kbd className="dp-mono dp-radius-sm bg-elevated px-1.5 py-0.5 text-[11px] text-muted-foreground">
          ⌘K
        </kbd>
      </button>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent
          data-dp-dir={dir}
          data-dp-theme={theme}
          className="dp-root dp-radius overflow-hidden border border-border bg-popover p-0 text-popover-foreground sm:max-w-md"
        >
          <DialogHeader className="sr-only">
            <DialogTitle>Search markets</DialogTitle>
            <DialogDescription>Select a trading pair</DialogDescription>
          </DialogHeader>
          <Command className="bg-popover text-popover-foreground">
            <CommandInput
              placeholder="Search pair..."
              className="text-sm text-foreground placeholder:text-muted-foreground"
            />
            <CommandList className="max-h-72">
              <CommandEmpty className="py-6 text-center text-xs text-muted-foreground">
                No markets found.
              </CommandEmpty>
              <CommandGroup heading={mode === "DEMO" ? "Demo Pairs" : "Spot Pairs"}>
                {MOCK_MARKETS.map((m) => {
                  const pct = toDecimal(m.changePct24h);
                  const isUp = pct ? pct.gte(0) : true;
                  return (
                    <CommandItem
                      key={m.base}
                      value={`${m.base} ${quote} ${m.name}`}
                      onSelect={() => {
                        onSelectPair?.(m.base);
                        setOpen(false);
                      }}
                      className="flex cursor-pointer items-center justify-between px-3 py-2 text-xs"
                    >
                      <div className="flex items-center gap-2">
                        <span className="dp-mono font-semibold text-foreground">
                          {m.base} / {quote}
                        </span>
                        <span className="text-muted-foreground">{m.name}</span>
                      </div>
                      <div className="dp-mono flex items-center gap-3">
                        <span className="font-medium text-foreground">
                          ${formatGroupedDecimal(m.price, m.tickDecimals)}
                        </span>
                        <span
                          className={cn(
                            "inline-flex min-w-[68px] items-center justify-end gap-0.5 font-medium",
                            isUp ? "text-buy" : "text-sell",
                          )}
                        >
                          {isUp ? (
                            <ArrowUpRight className="size-3" aria-hidden />
                          ) : (
                            <ArrowDownRight className="size-3" aria-hidden />
                          )}
                          {isUp ? "+" : ""}
                          {m.changePct24h}%
                        </span>
                      </div>
                    </CommandItem>
                  );
                })}
              </CommandGroup>
            </CommandList>
          </Command>
        </DialogContent>
      </Dialog>
    </>
  );
}

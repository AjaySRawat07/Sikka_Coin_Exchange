"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { CandlestickChart, LayoutDashboard, Search, Wallet } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Command,
  CommandDialog,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
  CommandSeparator,
} from "@/components/ui/command";
import { useAuthStore } from "@/features/auth/auth-store";
import { useMarkets } from "@/features/markets/use-markets";
import { getAssetVisual } from "@/lib/asset-meta";
import { useAccountModeStore } from "@/stores/account-mode-store";

export function MarketCommandPalette() {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const marketsQuery = useMarkets();
  const mode = useAccountModeStore((s) => s.mode);
  const isAuthenticated = useAuthStore((s) => s.isAuthenticated);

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

  function navigateTo(path: string) {
    setOpen(false);
    router.push(path);
  }

  const markets = marketsQuery.data ?? [];
  const activeMarkets = markets.filter((m) => (m.scope ?? "STANDARD") === mode);
  const secondaryMarkets = markets.filter((m) => (m.scope ?? "STANDARD") !== mode);

  return (
    <>
      <Button
        type="button"
        variant="ghost"
        size="icon"
        aria-label="Search markets"
        onClick={() => setOpen(true)}
        className="size-8 shrink-0 text-muted-foreground hover:text-foreground md:hidden"
      >
        <Search className="size-4" />
      </Button>

      <Button
        type="button"
        variant="outline"
        size="sm"
        onClick={() => setOpen(true)}
        className="hidden h-8 shrink-0 gap-2 border-border bg-secondary/50 px-2.5 text-xs text-muted-foreground hover:text-foreground md:inline-flex"
      >
        <Search className="size-3.5" />
        <span>Search</span>
        <kbd className="rounded bg-background/80 px-1.5 py-0.5 font-mono text-[10px]">
          ⌘K
        </kbd>
      </Button>

      <CommandDialog
        open={open}
        onOpenChange={setOpen}
        title="Search Markets"
        description="Jump to any trading pair or screen"
      >
        <Command>
          <CommandInput placeholder="Search pairs (BTC, ETH, SOL, XRP)..." />
          <CommandList>
            <CommandEmpty>No markets found.</CommandEmpty>
            {activeMarkets.length > 0 ? (
              <CommandGroup heading={mode === "DEMO" ? "Demo Markets" : "Spot Markets"}>
                {activeMarkets.map((market) => {
                  const visual = getAssetVisual(market.baseAsset.symbol);
                  return (
                    <CommandItem
                      key={market.id}
                      value={`${market.symbol} ${market.baseAsset.name}`}
                      onSelect={() => navigateTo(`/trade/${market.symbol}`)}
                      className="cursor-pointer justify-between"
                    >
                      <div className="flex items-center gap-2.5">
                        <span
                          className="flex size-6 items-center justify-center rounded-full text-[11px] font-bold"
                          style={{ backgroundColor: `${visual.color}22`, color: visual.color }}
                        >
                          {visual.glyph}
                        </span>
                        <span className="font-mono text-xs font-semibold">
                          {market.symbol.replace("_", " / ")}
                        </span>
                        <span className="text-xs text-muted-foreground">
                          {market.baseAsset.name}
                        </span>
                      </div>
                      <CandlestickChart className="size-3.5 text-muted-foreground" />
                    </CommandItem>
                  );
                })}
              </CommandGroup>
            ) : null}

            {secondaryMarkets.length > 0 ? (
              <CommandGroup heading={mode === "DEMO" ? "Spot Markets" : "Demo Markets"}>
                {secondaryMarkets.map((market) => {
                  const visual = getAssetVisual(market.baseAsset.symbol);
                  return (
                    <CommandItem
                      key={market.id}
                      value={`${market.symbol} ${market.baseAsset.name}`}
                      onSelect={() => navigateTo(`/trade/${market.symbol}`)}
                      className="cursor-pointer justify-between"
                    >
                      <div className="flex items-center gap-2.5">
                        <span
                          className="flex size-6 items-center justify-center rounded-full text-[11px] font-bold"
                          style={{ backgroundColor: `${visual.color}22`, color: visual.color }}
                        >
                          {visual.glyph}
                        </span>
                        <span className="font-mono text-xs font-medium">
                          {market.symbol.replace("_", " / ")}
                        </span>
                        <span className="text-xs text-muted-foreground">
                          {market.baseAsset.name}
                        </span>
                      </div>
                      <CandlestickChart className="size-3.5 text-muted-foreground" />
                    </CommandItem>
                  );
                })}
              </CommandGroup>
            ) : null}

            <CommandSeparator />
            <CommandGroup heading="Navigation">
              <CommandItem
                value="overview dashboard home"
                onSelect={() => navigateTo(isAuthenticated ? "/dashboard" : "/trade/BTC_VUSD")}
                className="cursor-pointer"
              >
                <LayoutDashboard className="size-4" />
                <span>{isAuthenticated ? "Dashboard" : "Dummy Terminal"}</span>
              </CommandItem>
              {isAuthenticated ? (
                <CommandItem
                  value="portfolio wallets deposit withdraw"
                  onSelect={() => navigateTo("/wallets")}
                  className="cursor-pointer"
                >
                  <Wallet className="size-4" />
                  <span>Wallets</span>
                </CommandItem>
              ) : null}
            </CommandGroup>
          </CommandList>
        </Command>
      </CommandDialog>
    </>
  );
}

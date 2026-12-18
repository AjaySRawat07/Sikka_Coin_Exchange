"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  ChevronDown,
  ChevronsUpDown,
  HelpCircle,
  LayoutDashboard,
  LogOut,
  RotateCcw,
  UserPlus,
  Wallet,
} from "lucide-react";
import { toast } from "sonner";
import { cn } from "cn";
import { ConnectionBadge } from "@/components/layout/connection-badge";
import { MarketCommandPalette } from "@/components/layout/market-command-palette";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useAuthStore } from "@/features/auth/auth-store";
import { useMarkets } from "@/features/markets/use-markets";
import { GuidedCoachPopup, PulseDot } from "@/features/onboarding/pulse-beacon";
import { useScopeValuation, useWallets } from "@/features/wallets/use-wallets";
import {
  getDefaultPairForScope,
  maskIfHidden,
  switchPairScope,
} from "@/lib/asset-meta";
import { formatGroupedDecimal } from "@/lib/decimal";
import { useAccountModeStore } from "@/stores/account-mode-store";
import { useGuestSandboxStore } from "@/stores/guest-sandbox-store";
import { useOnboardingStore } from "@/stores/onboarding-store";

export function Navbar() {
  const pathname = usePathname();
  const router = useRouter();

  const user = useAuthStore((s) => s.user);
  const isAuthenticated = useAuthStore((s) => s.isAuthenticated);
  const logout = useAuthStore((s) => s.logout);

  const mode = useAccountModeStore((s) => s.mode);
  const toggleMode = useAccountModeStore((s) => s.toggleMode);
  const hideBalances = useAccountModeStore((s) => s.hideBalances);

  const guestVusd = useGuestSandboxStore((s) => s.balances.VUSD?.available ?? "100000.00");
  const resetGuestSandbox = useGuestSandboxStore((s) => s.resetToDefault);

  const onboardingHydrated = useOnboardingStore((s) => s.hydrated);
  const onboardingStep = useOnboardingStore((s) => s.step);
  const dismissTour = useOnboardingStore((s) => s.dismissTour);
  const replayTour = useOnboardingStore((s) => s.replayTour);

  const walletsQuery = useWallets(isAuthenticated);
  const marketsQuery = useMarkets();

  const wallets = walletsQuery.data ?? [];
  const markets = marketsQuery.data ?? [];
  // Never poll 8 market ticker endpoints on unauthenticated routes
  const activeVal = useScopeValuation(wallets, markets, mode, isAuthenticated);

  const demoVusdAvail = wallets.find(
    (w) => (w.scope ?? "STANDARD") === "DEMO" && w.asset.symbol === "VUSD",
  )?.available;

  const authModeBalanceLabel = (() => {
    if (activeVal.summary.totalUsd !== null) {
      const formatted = `$${formatGroupedDecimal(activeVal.summary.totalUsd, 2, "0.00")}`;
      return maskIfHidden(mode === "DEMO" ? `${formatted} VUSD` : formatted, hideBalances);
    }
    if (mode === "DEMO" && demoVusdAvail) {
      return maskIfHidden(`$${formatGroupedDecimal(demoVusdAvail, 2)} VUSD`, hideBalances);
    }
    return mode === "DEMO" ? "VUSD" : "$0.00";
  })();

  function handleToggleAccountMode() {
    const nextMode = toggleMode();
    if (pathname.startsWith("/trade/")) {
      const currentSymbol = pathname.split("/trade/")[1]?.split("?")[0] || "BTC_VUSD";
      router.push(`/trade/${switchPairScope(currentSymbol, nextMode)}`);
    }
    toast.success(
      nextMode === "DEMO" ? "Switched to Demo mode" : "Switched to Spot mode",
    );
  }

  function handleResetDummy() {
    resetGuestSandbox();
    toast.success("Dummy balance reset to $100,000.00 VUSD");
  }

  function handleReplayGuide() {
    replayTour();
    if (!pathname.startsWith("/trade/")) {
      router.push(`/trade/${isAuthenticated ? getDefaultPairForScope(mode) : "BTC_VUSD"}`);
    }
    toast.info("Interactive guide restarted");
  }

  async function handleLogout() {
    await logout();
    toast.success("Signed out");
    if (pathname.startsWith("/wallets") || pathname.startsWith("/dashboard")) {
      router.replace("/trade/BTC_VUSD");
    }
  }

  const tradeHref = isAuthenticated
    ? `/trade/${getDefaultPairForScope(mode)}`
    : "/trade/BTC_VUSD";

  const navItems = isAuthenticated
    ? [
        {
          href: "/dashboard",
          label: "Dashboard",
          active: pathname === "/dashboard",
        },
        {
          href: tradeHref,
          label: "Trade",
          active: pathname.startsWith("/trade"),
        },
        {
          href: "/wallets",
          label: "Wallets",
          active: pathname.startsWith("/wallets"),
        },
      ]
    : [
        {
          href: "/",
          label: "Home",
          active: pathname === "/",
        },
        {
          href: "/trade/BTC_VUSD",
          label: "Dummy Terminal",
          active: pathname.startsWith("/trade"),
        },
      ];

  const userInitial = (user?.username || user?.email || "S").slice(0, 1).toUpperCase();
  const showConnectCoach =
    onboardingHydrated &&
    !isAuthenticated &&
    pathname.startsWith("/trade") &&
    onboardingStep === "connect_account";

  return (
    <header className="sticky top-0 z-40 h-13 overflow-x-clip border-b border-border bg-background/90 backdrop-blur-md">
      <div className="mx-auto flex h-full max-w-[1640px] items-center justify-between gap-2 px-2.5 sm:gap-3 sm:px-4">
        {/* Left: Compact Brand + Clean Nav */}
        <div className="flex shrink-0 items-center gap-4 sm:gap-5">
          <Link
            href={isAuthenticated ? "/dashboard" : "/"}
            className="group flex items-center gap-2 focus:outline-none"
          >
            <span className="flex size-7 items-center justify-center rounded-md border border-buy/30 bg-buy/12 text-buy">
              <svg
                className="size-3.5"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.4"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <polygon points="12 2 21 7 21 17 12 22 3 17 3 7 12 2" />
                <line x1="12" y1="22" x2="12" y2="12" />
                <polyline points="21 7 12 12 3 7" />
              </svg>
            </span>
            <span className="font-mono text-sm font-bold tracking-tight text-foreground">
              SIKKA
            </span>
          </Link>

          <nav className="hidden items-center gap-1 md:flex">
            {navItems.map((item) => (
              <Link
                key={item.label}
                href={item.href}
                className={cn(
                  "rounded-md px-3 py-1.5 text-xs font-semibold transition-colors",
                  item.active
                    ? "bg-buy/12 text-buy"
                    : "text-muted-foreground hover:bg-secondary hover:text-foreground",
                )}
              >
                {item.label}
              </Link>
            ))}
          </nav>
        </div>

        {/* Right: ⌘K, Dummy Conversion Pill OR Connected Scope Switcher, Status, Tour, Auth */}
        <div className="flex min-w-0 items-center gap-1.5 sm:gap-2">
          <MarketCommandPalette />

          {!isAuthenticated ? (
            <>
              {/* Persistent Guest Dummy Conversion Pill */}
              <div className="flex min-w-0 items-center gap-1.5 rounded-md border border-buy/30 bg-buy/10 px-2 py-1 text-[11px] text-buy sm:gap-2 sm:px-2.5 sm:text-xs">
                <span className="size-1.5 shrink-0 rounded-full bg-buy animate-pulse" />
                <span className="hidden font-semibold lg:inline">Dummy Account ·</span>
                <span className="truncate font-mono font-bold tabular-nums">
                  ${formatGroupedDecimal(guestVusd, 2, "100,000.00")}
                  <span className="hidden sm:inline"> VUSD</span>
                </span>
                <button
                  type="button"
                  onClick={handleResetDummy}
                  title="Reset dummy sandbox to $100,000 VUSD"
                  aria-label="Reset dummy balance"
                  className="ml-0.5 shrink-0 rounded p-0.5 text-buy/75 transition-colors hover:bg-buy/15 hover:text-buy"
                >
                  <RotateCcw className="size-3" />
                </button>
              </div>

              <div className="relative shrink-0">
                <Button
                  asChild
                  size="sm"
                  className={cn(
                    "h-8 gap-1 rounded-md bg-buy px-2.5 text-xs font-bold text-primary-foreground hover:bg-buy/90 sm:gap-1.5 sm:px-3",
                    showConnectCoach && "beacon-ring",
                  )}
                >
                  <Link href="/register">
                    {showConnectCoach ? <PulseDot className="mr-0.5" /> : <UserPlus className="size-3.5 shrink-0" />}
                    <span>
                      Connect<span className="hidden sm:inline"> Account</span>
                    </span>
                  </Link>
                </Button>

                {showConnectCoach ? (
                  <GuidedCoachPopup
                    stepLabel="Step 3 / 3"
                    title="Connect your real account"
                    caption="Switch from guest sandbox to your 0.00 USDT Spot account."
                    align="right"
                    onDismiss={dismissTour}
                    className="absolute"
                  />
                ) : null}
              </div>

              <Button
                asChild
                variant="ghost"
                size="sm"
                className="hidden h-8 px-2.5 text-xs text-muted-foreground hover:text-foreground sm:inline-flex"
              >
                <Link href={`/login?next=${encodeURIComponent(pathname)}`}>Sign In</Link>
              </Button>
            </>
          ) : (
            <>
              {/* Authenticated Spot / Demo Mode Switcher */}
              <button
                type="button"
                onClick={handleToggleAccountMode}
                title="Toggle Spot and Demo accounts"
                className={cn(
                  "flex min-w-0 max-w-[185px] items-center gap-1.5 rounded-md border px-2 py-1 text-[11px] font-semibold transition-colors sm:max-w-none sm:px-2.5 sm:text-xs",
                  mode === "STANDARD"
                    ? "border-sky-500/35 bg-sky-500/10 text-sky-300 hover:border-sky-500/60"
                    : "border-buy/30 bg-buy/10 text-buy hover:border-buy/50",
                )}
              >
                <span
                  className={cn(
                    "size-1.5 shrink-0 rounded-full",
                    mode === "STANDARD" ? "bg-sky-400" : "bg-buy animate-pulse",
                  )}
                />
                <span className="truncate font-mono tabular-nums">
                  {mode === "STANDARD"
                    ? `SPOT · ${authModeBalanceLabel}`
                    : `DEMO · ${authModeBalanceLabel}`}
                </span>
                <ChevronsUpDown className="size-3 shrink-0 opacity-70" />
              </button>

              {user ? (
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <button
                      type="button"
                      className="flex items-center gap-1.5 rounded-md border border-border bg-secondary/70 py-1 pl-1.5 pr-2 transition-colors hover:border-foreground/20"
                    >
                      <span className="flex size-5 items-center justify-center rounded bg-buy text-[11px] font-bold text-primary-foreground">
                        {userInitial}
                      </span>
                      <span className="hidden max-w-[110px] truncate text-xs font-medium text-foreground lg:inline">
                        {user.username || user.email.split("@")[0]}
                      </span>
                      <ChevronDown className="size-3 text-muted-foreground" />
                    </button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end" className="w-48">
                    <DropdownMenuLabel className="space-y-0.5">
                      <p className="truncate text-xs font-semibold text-foreground">
                        {user.username || user.email}
                      </p>
                      <p className="truncate text-[11px] font-normal text-muted-foreground">
                        {user.email}
                      </p>
                    </DropdownMenuLabel>
                    <DropdownMenuSeparator />
                    <DropdownMenuItem asChild>
                      <Link href="/dashboard" className="cursor-pointer gap-2 text-xs">
                        <LayoutDashboard className="size-3.5" />
                        Dashboard
                      </Link>
                    </DropdownMenuItem>
                    <DropdownMenuItem asChild>
                      <Link href="/wallets" className="cursor-pointer gap-2 text-xs">
                        <Wallet className="size-3.5" />
                        Wallets
                      </Link>
                    </DropdownMenuItem>
                    <DropdownMenuSeparator />
                    <DropdownMenuItem
                      onClick={() => void handleLogout()}
                      className="cursor-pointer gap-2 text-xs text-sell focus:text-sell"
                    >
                      <LogOut className="size-3.5" />
                      Sign out
                    </DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
              ) : null}
            </>
          )}

          {pathname.startsWith("/trade") ? (
            <ConnectionBadge className="hidden xl:inline-flex" />
          ) : null}

          <button
            type="button"
            onClick={handleReplayGuide}
            title="Show guided tour"
            aria-label="Show guided tour"
            className="hidden size-8 items-center justify-center rounded-md border border-border bg-secondary/50 text-muted-foreground transition-colors hover:text-buy sm:inline-flex"
          >
            <HelpCircle className="size-3.5" />
          </button>
        </div>
      </div>
    </header>
  );
}

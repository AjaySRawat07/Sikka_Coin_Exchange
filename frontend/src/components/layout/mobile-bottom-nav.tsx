"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  CandlestickChart,
  Home,
  LayoutGrid,
  LogIn,
  UserPlus,
  Wallet,
} from "lucide-react";
import { cn } from "cn";
import { useAuthStore } from "@/features/auth/auth-store";
import { getDefaultPairForScope } from "@/lib/asset-meta";
import { useAccountModeStore } from "@/stores/account-mode-store";

export function MobileBottomNav() {
  const pathname = usePathname();
  const isAuthenticated = useAuthStore((s) => s.isAuthenticated);
  const mode = useAccountModeStore((s) => s.mode);
  const tradeHref = isAuthenticated
    ? `/trade/${getDefaultPairForScope(mode)}`
    : "/trade/BTC_VUSD";

  const items = isAuthenticated
    ? [
        {
          href: "/dashboard",
          label: "Dashboard",
          icon: LayoutGrid,
          active: pathname === "/dashboard",
        },
        {
          href: tradeHref,
          label: "Trade",
          icon: CandlestickChart,
          active: pathname.startsWith("/trade"),
        },
        {
          href: "/wallets",
          label: "Wallets",
          icon: Wallet,
          active: pathname.startsWith("/wallets"),
        },
      ]
    : [
        {
          href: "/",
          label: "Home",
          icon: Home,
          active: pathname === "/",
        },
        {
          href: "/trade/BTC_VUSD",
          label: "Dummy",
          icon: CandlestickChart,
          active: pathname.startsWith("/trade"),
        },
        {
          href: "/register",
          label: "Connect",
          icon: UserPlus,
          active: pathname === "/register",
        },
        {
          href: "/login",
          label: "Sign In",
          icon: LogIn,
          active: pathname === "/login",
        },
      ];

  return (
    <nav
      aria-label="Mobile navigation"
      className={cn(
        "fixed bottom-0 left-0 right-0 z-40 grid h-14 border-t border-border bg-background/95 backdrop-blur-lg md:hidden",
        items.length === 3 ? "grid-cols-3" : "grid-cols-4",
      )}
    >
      {items.map((item) => {
        const Icon = item.icon;
        return (
          <Link
            key={item.label}
            href={item.href}
            className={cn(
              "flex flex-col items-center justify-center gap-0.5 text-[11px] font-medium transition-colors",
              item.active ? "text-buy" : "text-muted-foreground hover:text-foreground",
            )}
          >
            <Icon className="size-4" />
            <span>{item.label}</span>
          </Link>
        );
      })}
    </nav>
  );
}

"use client";

import type { ReactNode } from "react";
import dynamic from "next/dynamic";
import Link from "next/link";

const DynamicSikkaVault3D = dynamic(
  () =>
    import("@/components/three/sikka-sculpture-3d").then(
      (mod) => mod.SikkaSculpture3D,
    ),
  { ssr: false },
);

export function AuthSplitShell({
  children,
  headline = "Institutional spot & demo execution.",
  subtitle = "Real-time order books, live market depth, and instant switching between Demo and Spot.",
}: {
  children: ReactNode;
  headline?: string;
  subtitle?: string;
}) {
  return (
    <div className="grid min-h-screen grid-cols-1 bg-background lg:grid-cols-2">
      {/* Left: Minimal Centered Auth Form */}
      <div className="flex flex-col justify-between px-6 py-6 sm:px-10">
        <div className="flex items-center justify-between">
          <Link href="/" className="group flex items-center gap-2.5">
            <span className="flex size-8 items-center justify-center rounded-lg border border-buy/30 bg-buy/10 text-buy transition-transform group-hover:scale-105">
              <svg
                className="size-4"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.3"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <polygon points="12 2 21 7 21 17 12 22 3 17 3 7 12 2" />
                <line x1="12" y1="22" x2="12" y2="12" />
                <polyline points="21 7 12 12 3 7" />
              </svg>
            </span>
            <span className="text-base font-bold tracking-tight text-foreground">
              SIKKA
            </span>
          </Link>

          <Link
            href="/trade/BTC_VUSD"
            className="text-xs font-medium text-muted-foreground transition-colors hover:text-foreground"
          >
            Markets
          </Link>
        </div>

        <main className="mx-auto flex w-full max-w-[380px] flex-1 flex-col justify-center py-10">
          {children}
        </main>

        <div className="text-center text-[11px] text-muted-foreground lg:text-left">
          SIKKA Exchange
        </div>
      </div>

      {/* Right: Full-Height Dark Ambient Interactive Three.js 3D Vault */}
      <div
        className="relative hidden flex-col justify-between overflow-hidden border-l border-border bg-[#07080D] p-12 lg:flex"
        style={{
          backgroundImage:
            "radial-gradient(circle at 50% 48%, rgba(16, 185, 129, 0.14), transparent 64%)",
        }}
      >
        <div className="relative z-10 max-w-md space-y-3">
          <span className="inline-flex items-center gap-2 text-xs font-semibold uppercase tracking-widest text-buy">
            <span className="size-1.5 rounded-full bg-buy" />
            SIKKA
          </span>
          <h2 className="text-3xl font-semibold tracking-tight text-slate-50 leading-tight">
            {headline}
          </h2>
          <p className="text-sm leading-relaxed text-slate-400">{subtitle}</p>
        </div>

        <DynamicSikkaVault3D
          variant="vault"
          className="absolute inset-0 h-full w-full"
        />

        <div className="relative z-10 flex items-center gap-6 text-xs text-slate-400">
          <span className="inline-flex items-center gap-2">
            <span className="size-1.5 rounded-full bg-buy" />
            Live Market Feeds
          </span>
          <span>8 Liquid Crypto Pairs</span>
          <span>$100,000 Virtual Demo</span>
        </div>
      </div>
    </div>
  );
}

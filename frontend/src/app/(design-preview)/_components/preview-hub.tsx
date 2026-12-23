"use client";

import { useState } from "react";
import Link from "next/link";
import { ArrowRight, CheckCircle2, Hexagon, Moon, Sun } from "lucide-react";
import { cn } from "cn";
import { DIRECTION_LIST, type PreviewTheme } from "../_lib/preview-config";

export function PreviewHub() {
  const [hubTheme, setHubTheme] = useState<PreviewTheme>("dark");

  return (
    <div
      className="dp-root min-h-screen bg-background text-foreground"
      data-dp-dir="a"
      data-dp-theme={hubTheme}
    >
      <header className="border-b border-border bg-surface">
        <div className="mx-auto flex h-14 max-w-[1280px] items-center justify-between px-4">
          <div className="flex items-center gap-2.5">
            <span
              className="dp-radius-sm flex size-7 items-center justify-center border"
              style={{
                backgroundColor: "var(--dp-brand-tint)",
                borderColor: "var(--dp-brand-border)",
                color: "var(--primary)",
              }}
            >
              <Hexagon className="size-4" strokeWidth={2.2} aria-hidden />
            </span>
            <span className="text-[14px] font-semibold tracking-tight">
              SIKKA · Round 1b Design Directions
            </span>
          </div>

          <button
            type="button"
            onClick={() => setHubTheme((t) => (t === "dark" ? "light" : "dark"))}
            aria-label="Toggle hub theme"
            className="dp-focus dp-outline-btn inline-flex h-8 items-center gap-1.5 px-3 text-[12px] font-medium"
          >
            {hubTheme === "dark" ? (
              <>
                <Sun className="size-3.5" aria-hidden />
                <span>Light</span>
              </>
            ) : (
              <>
                <Moon className="size-3.5" aria-hidden />
                <span>Dark</span>
              </>
            )}
          </button>
        </div>
      </header>

      <main className="mx-auto max-w-[1280px] space-y-6 px-4 py-10">
        <div className="max-w-2xl space-y-2">
          <h1 className="text-[28px] font-semibold tracking-tight text-foreground">
            Three Structurally Different Exchange UIs
          </h1>
          <p className="text-[14px] text-muted-foreground">
            Each direction differs in terminal structure, row density, corner
            radius, typography, and landing presentation.
          </p>
        </div>

        <div className="grid grid-cols-1 gap-5 lg:grid-cols-3">
          {DIRECTION_LIST.map((dir) => {
            const isRecommended = dir.id === "a";
            return (
              <article
                key={dir.id}
                data-dp-dir={dir.id}
                data-dp-theme={hubTheme}
                className={cn(
                  "dp-root dp-radius flex flex-col justify-between border bg-surface p-5",
                  isRecommended ? "border-primary" : "border-border",
                )}
              >
                <div className="space-y-4">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <span className="dp-mono text-[12px] font-semibold text-primary">
                        Direction {dir.code}
                      </span>
                      <h2 className="mt-0.5 text-[20px] font-semibold text-foreground">
                        {dir.name}
                      </h2>
                    </div>

                    {isRecommended ? (
                      <span
                        className="dp-radius-sm inline-flex items-center gap-1 border px-2 py-0.5 text-[11px] font-semibold"
                        style={{
                          backgroundColor: "var(--dp-brand-tint)",
                          borderColor: "var(--dp-brand-border)",
                          color: "var(--primary)",
                        }}
                      >
                        <CheckCircle2 className="size-3" aria-hidden />
                        Recommended
                      </span>
                    ) : null}
                  </div>

                  <p className="text-[12px] leading-relaxed text-muted-foreground">
                    {dir.intent}
                  </p>

                  {/* 5-Color Swatch Strip */}
                  <div className="space-y-2">
                    <span className="text-[11px] font-medium text-muted-foreground">
                      5-Color Palette ({hubTheme === "dark" ? "Dark" : "Light"})
                    </span>
                    <div className="grid grid-cols-5 gap-1.5">
                      {dir.palette.map((swatch) => {
                        const hex =
                          hubTheme === "dark" ? swatch.darkHex : swatch.lightHex;
                        return (
                          <div key={swatch.role} className="space-y-1">
                            <div
                              className="dp-radius-sm h-9 w-full border border-border"
                              style={{ backgroundColor: hex }}
                              title={`${swatch.name}: ${hex}`}
                            />
                            <p className="truncate text-[11px] font-medium text-foreground">
                              {swatch.role}
                            </p>
                            <p className="dp-mono text-[11px] text-muted-foreground">
                              {hex}
                            </p>
                          </div>
                        );
                      })}
                    </div>
                  </div>

                  {/* Structure, Density & Type */}
                  <div className="dp-radius space-y-1.5 border border-border bg-elevated p-3 text-[12px]">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-muted-foreground">Density</span>
                      <span className="dp-mono text-[11px] font-medium text-foreground">
                        {dir.density.label}
                      </span>
                    </div>
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-muted-foreground">Type</span>
                      <span className="text-[11px] font-medium text-foreground">
                        {dir.typePairing.sans} + {dir.typePairing.numeric}
                      </span>
                    </div>
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-muted-foreground">Radius</span>
                      <span className="dp-mono text-[11px] text-foreground">
                        {dir.radiusLabel} · Default {dir.defaultTheme}
                      </span>
                    </div>
                    <div className="border-t border-border pt-1.5 text-[11px] text-muted-foreground">
                      {dir.structure}
                    </div>
                  </div>
                </div>

                {/* Prototype Launch Links */}
                <div className="mt-5 grid grid-cols-2 gap-2 border-t border-border pt-4">
                  <Link
                    href={`/design-preview/${dir.id}/trade?theme=dark`}
                    className="dp-focus dp-radius inline-flex h-9 items-center justify-between bg-primary px-3 text-[12px] font-semibold text-primary-foreground transition-opacity hover:opacity-90"
                  >
                    <span>Trade Dark</span>
                    <ArrowRight className="size-3.5" aria-hidden />
                  </Link>
                  <Link
                    href={`/design-preview/${dir.id}/trade?theme=light`}
                    className="dp-focus dp-outline-btn inline-flex h-9 items-center justify-between px-3 text-[12px] font-medium"
                  >
                    <span>Trade Light</span>
                    <ArrowRight className="size-3.5" aria-hidden />
                  </Link>
                  <Link
                    href={`/design-preview/${dir.id}/landing?theme=dark`}
                    className="dp-focus dp-outline-btn inline-flex h-8 items-center justify-between px-3 text-[12px] font-medium"
                  >
                    <span>Landing Dark</span>
                    <ArrowRight className="size-3" aria-hidden />
                  </Link>
                  <Link
                    href={`/design-preview/${dir.id}/landing?theme=light`}
                    className="dp-focus dp-outline-btn inline-flex h-8 items-center justify-between px-3 text-[12px] font-medium"
                  >
                    <span>Landing Light</span>
                    <ArrowRight className="size-3" aria-hidden />
                  </Link>
                </div>
              </article>
            );
          })}
        </div>
      </main>
    </div>
  );
}

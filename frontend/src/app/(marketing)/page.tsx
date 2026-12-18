import Link from "next/link";
import { ArrowRight, UserPlus } from "lucide-react";
import { Navbar } from "@/components/layout/navbar";
import { Button } from "@/components/ui/button";
import { LiveTickerStrip } from "@/features/markets/live-ticker-strip";

export default function LandingPage() {
  return (
    <div className="flex min-h-screen flex-col bg-background">
      <Navbar />

      <main className="flex flex-1 flex-col justify-between">
        <section
          className="flex flex-1 items-center border-b border-border py-20 sm:py-28"
          style={{
            backgroundImage:
              "radial-gradient(circle at 50% 0%, rgba(16, 185, 129, 0.12), transparent 52%)",
          }}
        >
          <div className="mx-auto max-w-3xl px-4 text-center">
            <div className="mb-5 inline-flex items-center gap-2 rounded-full border border-buy/30 bg-buy/10 px-3 py-1 font-mono text-[11px] font-semibold text-buy">
              <span className="size-1.5 rounded-full bg-buy animate-pulse" />
              <span>INSTANT $100,000 VUSD SANDBOX · ZERO SIGNUP WALL</span>
            </div>

            <h1 className="text-4xl font-bold tracking-tight text-foreground sm:text-6xl">
              Trade live crypto books{" "}
              <span className="text-buy">in seconds.</span>
            </h1>

            <p className="mx-auto mt-4 max-w-md text-sm text-muted-foreground sm:text-base">
              Practice with $100k dummy liquidity or connect a Spot account.
            </p>

            <div className="mt-8 flex flex-wrap items-center justify-center gap-3">
              <Button
                asChild
                size="lg"
                className="beacon-ring h-11 gap-2 rounded-lg bg-buy px-6 text-sm font-bold text-primary-foreground hover:bg-buy/90"
              >
                <Link href="/trade/BTC_VUSD">
                  <span>Try Dummy ($100k)</span>
                  <ArrowRight className="size-4" />
                </Link>
              </Button>

              <Button
                asChild
                variant="outline"
                size="lg"
                className="h-11 gap-2 rounded-lg border-border bg-surface px-6 text-sm font-semibold hover:border-foreground/25"
              >
                <Link href="/register">
                  <UserPlus className="size-4" />
                  <span>Connect Account</span>
                </Link>
              </Button>
            </div>
          </div>
        </section>

        <LiveTickerStrip />
      </main>

      <footer className="border-t border-border py-4 text-center font-mono text-[11px] text-muted-foreground">
        SIKKA EXCHANGE · SIMULATED PRACTICE TRADING
      </footer>
    </div>
  );
}

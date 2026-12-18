"use client";

import Link from "next/link";
import { getAssetVisual, maskIfHidden } from "@/lib/asset-meta";
import { formatGroupedDecimal, toDecimal } from "@/lib/decimal";
import type { TickerDTO } from "@/types/market";
import type { WalletDTO } from "@/types/wallet";

const NON_TRADABLE_ASSETS = new Set(["INR", "USDT", "VUSD"]);

export function WalletTable({
  wallets,
  tickerByAsset,
  hideBalances = false,
  onDeposit,
  onWithdraw,
}: {
  wallets: WalletDTO[];
  tickerByAsset?: Map<string, TickerDTO | null>;
  hideBalances?: boolean;
  onDeposit?: (symbol: string) => void;
  onWithdraw?: (symbol: string) => void;
}) {
  if (wallets.length === 0) {
    return (
      <div className="py-12 text-center text-xs text-muted-foreground">
        No balances in this account yet.
      </div>
    );
  }

  function resolveUsdDisplay(wallet: WalletDTO): string {
    const symbol = wallet.asset.symbol;
    if (symbol === "USDT" || symbol === "VUSD") {
      return maskIfHidden(`$${formatGroupedDecimal(wallet.total, 2, "0.00")}`, hideBalances);
    }
    if (symbol === "INR") {
      return "--";
    }
    const ticker = tickerByAsset?.get(symbol) ?? null;
    const mid = ticker && !ticker.isStale ? toDecimal(ticker.midPrice) : null;
    const total = toDecimal(wallet.total);
    if (mid && total) {
      return maskIfHidden(`$${formatGroupedDecimal(total.mul(mid), 2, "0.00")}`, hideBalances);
    }
    if (total?.gt(0)) {
      return "Price N/A";
    }
    return maskIfHidden("$0.00", hideBalances);
  }

  return (
    <>
      {/* Desktop Table */}
      <div className="hidden overflow-x-auto md:block">
        <table className="w-full border-collapse text-left">
          <thead>
            <tr className="border-b border-border text-[11px] font-medium uppercase tracking-wider text-muted-foreground">
              <th className="px-5 py-3">Asset</th>
              <th className="px-4 py-3 text-right">Available</th>
              <th className="px-4 py-3 text-right">Locked</th>
              <th className="px-4 py-3 text-right">Total</th>
              <th className="px-4 py-3 text-right">USD Value</th>
              <th className="px-5 py-3 text-right">Action</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border text-sm">
            {wallets.map((wallet) => {
              const symbol = wallet.asset.symbol;
              const isDemo = (wallet.scope ?? "STANDARD") === "DEMO" || wallet.asset.isVirtual;
              const quoteSuffix = isDemo ? "VUSD" : "USDT";
              const tradeHref = NON_TRADABLE_ASSETS.has(symbol)
                ? `/trade/BTC_${quoteSuffix}`
                : `/trade/${symbol}_${quoteSuffix}`;
              const visual = getAssetVisual(symbol);
              const canDeposit = !isDemo && wallet.asset.canDeposit !== false && Boolean(onDeposit);
              const canWithdraw = !isDemo && wallet.asset.canWithdraw !== false && Boolean(onWithdraw);

              return (
                <tr
                  key={wallet.id}
                  className="transition-colors hover:bg-secondary/40"
                >
                  <td className="px-5 py-3.5">
                    <div className="flex items-center gap-3">
                      <span
                        className="flex size-8 shrink-0 items-center justify-center rounded-full text-xs font-bold"
                        style={{ backgroundColor: `${visual.color}22`, color: visual.color }}
                      >
                        {visual.glyph}
                      </span>
                      <div>
                        <div className="font-mono text-sm font-semibold text-foreground">
                          {symbol}
                        </div>
                        <div className="text-xs text-muted-foreground">
                          {wallet.asset.name}
                        </div>
                      </div>
                    </div>
                  </td>
                  <td className="px-4 py-3.5 text-right font-mono text-sm tabular-nums text-foreground">
                    {maskIfHidden(wallet.available, hideBalances)}
                  </td>
                  <td className="px-4 py-3.5 text-right font-mono text-sm tabular-nums text-muted-foreground">
                    {maskIfHidden(wallet.locked, hideBalances)}
                  </td>
                  <td className="px-4 py-3.5 text-right font-mono text-sm font-semibold tabular-nums text-foreground">
                    {maskIfHidden(wallet.total, hideBalances)}
                  </td>
                  <td className="px-4 py-3.5 text-right font-mono text-sm font-medium tabular-nums text-foreground">
                    {resolveUsdDisplay(wallet)}
                  </td>
                  <td className="px-5 py-3.5 text-right">
                    <div className="flex items-center justify-end gap-2">
                      {canDeposit ? (
                        <button
                          type="button"
                          onClick={() => onDeposit?.(symbol)}
                          className="rounded-lg bg-buy/12 px-2.5 py-1 text-xs font-semibold text-buy transition-colors hover:bg-buy/20"
                        >
                          Deposit
                        </button>
                      ) : null}
                      {canWithdraw ? (
                        <button
                          type="button"
                          onClick={() => onWithdraw?.(symbol)}
                          className="rounded-lg border border-border px-2.5 py-1 text-xs font-medium text-muted-foreground transition-colors hover:border-foreground/20 hover:text-foreground"
                        >
                          Withdraw
                        </button>
                      ) : null}
                      {symbol !== "INR" ? (
                        <Link
                          href={tradeHref}
                          className="rounded-lg border border-border bg-secondary/70 px-3 py-1 text-xs font-semibold text-foreground transition-colors hover:border-buy/40 hover:text-buy"
                        >
                          Trade
                        </Link>
                      ) : null}
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {/* Mobile Tap-Friendly List Rows */}
      <div className="divide-y divide-border md:hidden">
        {wallets.map((wallet) => {
          const symbol = wallet.asset.symbol;
          const isDemo = (wallet.scope ?? "STANDARD") === "DEMO" || wallet.asset.isVirtual;
          const quoteSuffix = isDemo ? "VUSD" : "USDT";
          const tradeHref = NON_TRADABLE_ASSETS.has(symbol)
            ? `/trade/BTC_${quoteSuffix}`
            : `/trade/${symbol}_${quoteSuffix}`;
          const visual = getAssetVisual(symbol);

          return (
            <Link
              key={wallet.id}
              href={symbol === "INR" ? "/wallets" : tradeHref}
              className="flex items-center justify-between px-4 py-3.5 transition-colors active:bg-secondary/60"
            >
              <div className="flex items-center gap-3">
                <span
                  className="flex size-8 items-center justify-center rounded-full text-xs font-bold"
                  style={{ backgroundColor: `${visual.color}22`, color: visual.color }}
                >
                  {visual.glyph}
                </span>
                <div>
                  <p className="font-mono text-sm font-semibold text-foreground">{symbol}</p>
                  <p className="text-xs text-muted-foreground">{wallet.asset.name}</p>
                </div>
              </div>
              <div className="text-right font-mono tabular-nums">
                <p className="text-sm font-semibold text-foreground">
                  {maskIfHidden(wallet.total, hideBalances)}
                </p>
                <p className="text-xs text-muted-foreground">{resolveUsdDisplay(wallet)}</p>
              </div>
            </Link>
          );
        })}
      </div>
    </>
  );
}

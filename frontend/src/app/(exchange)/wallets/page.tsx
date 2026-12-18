"use client";

import { useMemo, useState } from "react";
import Decimal from "decimal.js";
import {
  ArrowDownLeft,
  ArrowUpRight,
  Eye,
  EyeOff,
} from "lucide-react";
import { cn } from "cn";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { AuthGuard } from "@/features/auth/auth-guard";
import { useMarkets } from "@/features/markets/use-markets";
import { PulseDot } from "@/features/onboarding/pulse-beacon";
import { DepositDialog } from "@/features/wallets/deposit-dialog";
import {
  useDeposits,
  useScopeValuation,
  useWallets,
  useWithdrawals,
} from "@/features/wallets/use-wallets";
import { WalletTable } from "@/features/wallets/wallet-table";
import { WithdrawDialog } from "@/features/wallets/withdraw-dialog";
import { getAssetVisual, maskIfHidden } from "@/lib/asset-meta";
import { formatGroupedDecimal, toDecimal } from "@/lib/decimal";
import { useAccountModeStore } from "@/stores/account-mode-store";

type PortfolioTab = "holdings" | "deposits" | "withdrawals";

function PortfolioContent() {
  const mode = useAccountModeStore((s) => s.mode);
  const hideBalances = useAccountModeStore((s) => s.hideBalances);
  const toggleHideBalances = useAccountModeStore((s) => s.toggleHideBalances);

  const walletsQuery = useWallets(true);
  const depositsQuery = useDeposits(mode === "STANDARD");
  const withdrawalsQuery = useWithdrawals(mode === "STANDARD");
  const marketsQuery = useMarkets();

  const [selectedTab, setSelectedTab] = useState<PortfolioTab>("holdings");
  // Automatically reset to Holdings whenever user switches from STANDARD to DEMO
  const activeTab: PortfolioTab = mode === "DEMO" ? "holdings" : selectedTab;

  const [hideZero, setHideZero] = useState(false);
  const [depositState, setDepositState] = useState<{ open: boolean; asset: string }>({
    open: false,
    asset: "USDT",
  });
  const [withdrawState, setWithdrawState] = useState<{ open: boolean; asset: string }>({
    open: false,
    asset: "USDT",
  });

  const wallets = useMemo(() => walletsQuery.data ?? [], [walletsQuery.data]);
  const markets = useMemo(() => marketsQuery.data ?? [], [marketsQuery.data]);

  const activeWallets = useMemo(
    () => wallets.filter((w) => (w.scope ?? "STANDARD") === mode),
    [wallets, mode],
  );
  const spotWallets = useMemo(
    () => wallets.filter((w) => (w.scope ?? "STANDARD") === "STANDARD"),
    [wallets],
  );

  const visibleWallets = useMemo(() => {
    if (!hideZero) return activeWallets;
    return activeWallets.filter((w) => (toDecimal(w.total) ?? new Decimal(0)).gt(0));
  }, [activeWallets, hideZero]);

  const activeVal = useScopeValuation(wallets, markets, mode, true);
  const isZeroSpotPortfolio =
    mode === "STANDARD" &&
    !walletsQuery.isLoading &&
    (activeVal.summary.totalUsd ?? new Decimal(0)).lte(0);

  const totalDisplay = activeVal.summary.hasMissingOrStalePrices
    ? "--"
    : maskIfHidden(
        `$${formatGroupedDecimal(activeVal.summary.totalUsd, 2, "0.00")}`,
        hideBalances,
      );

  const availDisplay = activeVal.summary.hasMissingOrStalePrices
    ? "--"
    : maskIfHidden(
        `$${formatGroupedDecimal(activeVal.summary.availableUsd, 2, "0.00")}`,
        hideBalances,
      );

  const lockedDisplay = activeVal.summary.hasMissingOrStalePrices
    ? "--"
    : maskIfHidden(
        `$${formatGroupedDecimal(activeVal.summary.lockedUsd, 2, "0.00")}`,
        hideBalances,
      );

  return (
    <div className="mx-auto max-w-[1640px] space-y-4 px-3 py-4 sm:px-4">
      {/* Zero-Balance Spot Callout Banner */}
      {isZeroSpotPortfolio ? (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-buy/35 bg-buy/10 px-4 py-3">
          <div className="flex items-center gap-2.5 text-xs">
            <PulseDot />
            <span className="font-semibold text-foreground">
              Spot balance is 0.00 USDT.
            </span>
            <span className="text-muted-foreground">
              Deposit simulated Spot funds to trade live pairs.
            </span>
          </div>
          <Button
            type="button"
            size="sm"
            onClick={() => setDepositState({ open: true, asset: "USDT" })}
            className="h-8 gap-1.5 rounded-md bg-buy px-3 text-xs font-bold text-primary-foreground hover:bg-buy/90"
          >
            <ArrowDownLeft className="size-3.5" />
            Deposit USDT
          </Button>
        </div>
      ) : null}

      {/* Top Portfolio Summary */}
      <div className="surface-panel rounded-lg p-4 sm:p-5">
        <div className="flex flex-col justify-between gap-4 md:flex-row md:items-center">
          <div>
            <div className="flex items-center gap-2 text-xs font-medium text-muted-foreground">
              <span>Total Balance</span>
              <button
                type="button"
                onClick={toggleHideBalances}
                aria-label={hideBalances ? "Show balances" : "Hide balances"}
                className="text-muted-foreground hover:text-foreground"
              >
                {hideBalances ? <EyeOff className="size-3.5" /> : <Eye className="size-3.5" />}
              </button>
            </div>
            <div className="mt-1 flex flex-wrap items-baseline gap-2">
              <h1 className="break-all font-mono text-2xl font-bold tracking-tight tabular-nums text-foreground sm:text-3xl">
                {totalDisplay}
              </h1>
              <span className="font-mono text-xs text-muted-foreground">
                {mode === "DEMO" ? "VUSD" : "USD"}
              </span>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-5">
            <div>
              <span className="block text-[11px] text-muted-foreground">Available</span>
              <span className="font-mono text-sm font-semibold tabular-nums text-foreground">
                {availDisplay}
              </span>
            </div>
            <div className="h-6 w-px bg-border" />
            <div>
              <span className="block text-[11px] text-muted-foreground">Locked</span>
              <span className="font-mono text-sm font-semibold tabular-nums text-foreground">
                {lockedDisplay}
              </span>
            </div>

            {mode === "STANDARD" ? (
              <div className="flex items-center gap-2">
                <Button
                  type="button"
                  size="sm"
                  onClick={() => setDepositState({ open: true, asset: "USDT" })}
                  className="h-8 gap-1.5 rounded-md bg-buy px-3.5 text-xs font-bold text-primary-foreground hover:bg-buy/90"
                >
                  <ArrowDownLeft className="size-3.5" />
                  Deposit
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => setWithdrawState({ open: true, asset: "USDT" })}
                  className="h-8 gap-1.5 rounded-md px-3.5 text-xs font-medium"
                >
                  <ArrowUpRight className="size-3.5" />
                  Withdraw
                </Button>
              </div>
            ) : null}
          </div>
        </div>

        {activeVal.summary.allocations.length > 0 ? (
          <div className="mt-4 flex h-2 w-full gap-0.5 overflow-hidden rounded-full bg-secondary">
            {activeVal.summary.allocations.map((slice) => {
              const visual = getAssetVisual(slice.symbol);
              return (
                <div
                  key={slice.symbol}
                  style={{
                    width: `${Math.max(slice.percentage, 1)}%`,
                    backgroundColor: visual.color,
                  }}
                  className="h-full"
                  title={`${slice.symbol}: ${slice.percentage.toFixed(1)}%`}
                />
              );
            })}
          </div>
        ) : null}
      </div>

      {/* Holdings & Transfer History */}
      <div className="surface-panel overflow-hidden rounded-lg">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border px-4 py-2.5">
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => setSelectedTab("holdings")}
              className={cn(
                "rounded-md px-2.5 py-1 text-xs font-semibold transition-colors",
                activeTab === "holdings"
                  ? "bg-buy/15 text-buy"
                  : "text-muted-foreground hover:text-foreground",
              )}
            >
              Balances ({activeWallets.length})
            </button>
            {mode === "STANDARD" ? (
              <>
                <button
                  type="button"
                  onClick={() => setSelectedTab("deposits")}
                  className={cn(
                    "rounded-md px-2.5 py-1 text-xs font-semibold transition-colors",
                    activeTab === "deposits"
                      ? "bg-buy/15 text-buy"
                      : "text-muted-foreground hover:text-foreground",
                  )}
                >
                  Deposits ({depositsQuery.data?.length ?? 0})
                </button>
                <button
                  type="button"
                  onClick={() => setSelectedTab("withdrawals")}
                  className={cn(
                    "rounded-md px-2.5 py-1 text-xs font-semibold transition-colors",
                    activeTab === "withdrawals"
                      ? "bg-buy/15 text-buy"
                      : "text-muted-foreground hover:text-foreground",
                  )}
                >
                  Withdrawals ({withdrawalsQuery.data?.length ?? 0})
                </button>
              </>
            ) : null}
          </div>

          {activeTab === "holdings" ? (
            <label className="flex cursor-pointer items-center gap-2 text-xs text-muted-foreground">
              <input
                type="checkbox"
                checked={hideZero}
                onChange={(e) => setHideZero(e.target.checked)}
                className="size-3.5 accent-buy"
              />
              <span>Hide 0.00</span>
            </label>
          ) : null}
        </div>

        {walletsQuery.isLoading ? (
          <div className="p-4">
            <Skeleton className="h-48 w-full rounded-md bg-secondary/60" />
          </div>
        ) : activeTab === "holdings" ? (
          <WalletTable
            wallets={visibleWallets}
            tickerByAsset={activeVal.tickerByAsset}
            hideBalances={hideBalances}
            onDeposit={
              mode === "STANDARD"
                ? (asset) => setDepositState({ open: true, asset })
                : undefined
            }
            onWithdraw={
              mode === "STANDARD"
                ? (asset) => setWithdrawState({ open: true, asset })
                : undefined
            }
          />
        ) : activeTab === "deposits" ? (
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-border text-[10px] uppercase text-muted-foreground">
                  <th className="px-4 py-2.5">Asset</th>
                  <th className="px-4 py-2.5 text-right">Amount</th>
                  <th className="px-4 py-2.5">Status</th>
                  <th className="px-4 py-2.5 text-right">Time</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border font-mono tabular-nums">
                {(depositsQuery.data ?? []).length === 0 ? (
                  <tr>
                    <td colSpan={4} className="py-8 text-center font-sans text-muted-foreground">
                      No deposits yet.
                    </td>
                  </tr>
                ) : (
                  (depositsQuery.data ?? []).map((dep) => (
                    <tr key={dep.id} className="hover:bg-secondary/40">
                      <td className="px-4 py-2.5 font-semibold text-foreground">
                        {dep.asset.symbol}
                      </td>
                      <td className="px-4 py-2.5 text-right text-buy">+{dep.amount}</td>
                      <td className="px-4 py-2.5 text-muted-foreground">{dep.status}</td>
                      <td className="px-4 py-2.5 text-right text-muted-foreground">
                        {new Date(dep.createdAt).toLocaleString()}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-border text-[10px] uppercase text-muted-foreground">
                  <th className="px-4 py-2.5">Asset</th>
                  <th className="px-4 py-2.5 text-right">Amount</th>
                  <th className="px-4 py-2.5">Destination</th>
                  <th className="px-4 py-2.5">Status</th>
                  <th className="px-4 py-2.5 text-right">Time</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border font-mono tabular-nums">
                {(withdrawalsQuery.data ?? []).length === 0 ? (
                  <tr>
                    <td colSpan={5} className="py-8 text-center font-sans text-muted-foreground">
                      No withdrawals yet.
                    </td>
                  </tr>
                ) : (
                  (withdrawalsQuery.data ?? []).map((wd) => (
                    <tr key={wd.id} className="hover:bg-secondary/40">
                      <td className="px-4 py-2.5 font-semibold text-foreground">
                        {wd.asset.symbol}
                      </td>
                      <td className="px-4 py-2.5 text-right text-sell">-{wd.amount}</td>
                      <td className="max-w-[180px] truncate px-4 py-2.5 text-muted-foreground">
                        {wd.destinationAddress}
                      </td>
                      <td className="px-4 py-2.5 text-muted-foreground">{wd.status}</td>
                      <td className="px-4 py-2.5 text-right text-muted-foreground">
                        {new Date(wd.createdAt).toLocaleString()}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <DepositDialog
        open={depositState.open}
        onOpenChange={(open) => setDepositState((s) => ({ ...s, open }))}
        wallets={spotWallets}
        defaultAsset={depositState.asset}
      />

      <WithdrawDialog
        open={withdrawState.open}
        onOpenChange={(open) => setWithdrawState((s) => ({ ...s, open }))}
        wallets={spotWallets}
        defaultAsset={withdrawState.asset}
      />
    </div>
  );
}

export default function WalletsPage() {
  return (
    <AuthGuard>
      <PortfolioContent />
    </AuthGuard>
  );
}

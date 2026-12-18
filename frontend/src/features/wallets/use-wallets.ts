import { useMutation, useQueries, useQuery, useQueryClient } from "@tanstack/react-query";
import Decimal from "decimal.js";
import { marketApi, walletApi } from "@/lib/api-client";
import { toDecimal } from "@/lib/decimal";
import type { MarketDTO, TickerDTO } from "@/types/market";
import type {
  CreateDepositPayload,
  CreateWithdrawalPayload,
  WalletDTO,
  WalletScope,
} from "@/types/wallet";

export const walletQueryKeys = {
  wallets: ["wallets"] as const,
  demoGrant: ["demo-grant"] as const,
  deposits: ["deposits"] as const,
  withdrawals: ["withdrawals"] as const,
};

export function useWallets(enabled = true) {
  return useQuery({
    queryKey: walletQueryKeys.wallets,
    queryFn: async () => {
      const data = await walletApi.getWallets();
      return data.wallets;
    },
    enabled,
    refetchInterval: enabled ? 15_000 : false,
  });
}

export function useDemoGrant(enabled = true) {
  return useQuery({
    queryKey: walletQueryKeys.demoGrant,
    queryFn: async () => {
      const data = await walletApi.getDemoGrant();
      return data.grant;
    },
    enabled,
  });
}

export interface AssetAllocationSlice {
  symbol: string;
  valueUsd: Decimal;
  percentage: number;
  stale: boolean;
}

export interface ScopeValuationSummary {
  totalUsd: Decimal | null;
  availableUsd: Decimal | null;
  lockedUsd: Decimal | null;
  hasMissingOrStalePrices: boolean;
  missingAssets: string[];
  allocations: AssetAllocationSlice[];
}

export function useScopeValuation(
  wallets: WalletDTO[],
  markets: MarketDTO[],
  scope: WalletScope,
  enabled = true,
) {
  const quoteSymbol = scope === "DEMO" ? "VUSD" : "USDT";
  const scopedMarkets = enabled
    ? markets.filter((m) => (m.scope ?? "STANDARD") === scope)
    : [];

  const tickerQueries = useQueries({
    queries: scopedMarkets.map((market) => ({
      queryKey: ["market-ticker", market.symbol],
      queryFn: () => marketApi.getMarketBySymbol(market.symbol),
      staleTime: 15_000,
      refetchInterval: 20_000,
      retry: 0,
    })),
  });

  const tickerByAsset = new Map<string, TickerDTO | null>();
  scopedMarkets.forEach((market, idx) => {
    const res = tickerQueries[idx]?.data;
    tickerByAsset.set(market.baseAsset.symbol, res?.ticker ?? null);
  });

  const scopedWallets = wallets.filter((w) => (w.scope ?? "STANDARD") === scope);
  const missingAssets: string[] = [];
  let totalUsd = new Decimal(0);
  let availableUsd = new Decimal(0);
  let lockedUsd = new Decimal(0);
  let anyValued = false;
  const rawSlices: Array<{ symbol: string; valueUsd: Decimal }> = [];

  for (const wallet of scopedWallets) {
    const sym = wallet.asset.symbol;
    if (sym === "INR") continue;

    const totalDec = toDecimal(wallet.total) ?? new Decimal(0);
    const availDec = toDecimal(wallet.available) ?? new Decimal(0);
    const lockDec = toDecimal(wallet.locked) ?? new Decimal(0);

    if (sym === quoteSymbol || sym === "USDT" || sym === "VUSD") {
      totalUsd = totalUsd.plus(totalDec);
      availableUsd = availableUsd.plus(availDec);
      lockedUsd = lockedUsd.plus(lockDec);
      if (totalDec.gt(0)) {
        anyValued = true;
        rawSlices.push({ symbol: sym, valueUsd: totalDec });
      }
      continue;
    }

    const ticker = tickerByAsset.get(sym);
    const mid = ticker && !ticker.isStale ? toDecimal(ticker.midPrice) : null;

    if (!mid) {
      if (totalDec.gt(0)) {
        missingAssets.push(sym);
      }
      continue;
    }

    const val = totalDec.mul(mid);
    totalUsd = totalUsd.plus(val);
    availableUsd = availableUsd.plus(availDec.mul(mid));
    lockedUsd = lockedUsd.plus(lockDec.mul(mid));
    if (val.gt(0)) {
      anyValued = true;
      rawSlices.push({ symbol: sym, valueUsd: val });
    }
  }

  const allocations: AssetAllocationSlice[] = rawSlices
    .sort((a, b) => b.valueUsd.comparedTo(a.valueUsd))
    .map((slice) => ({
      symbol: slice.symbol,
      valueUsd: slice.valueUsd,
      percentage: totalUsd.gt(0)
        ? slice.valueUsd.div(totalUsd).mul(100).toNumber()
        : 0,
      stale: false,
    }));

  const hasMissingOrStalePrices = missingAssets.length > 0;

  const summary: ScopeValuationSummary = {
    totalUsd: hasMissingOrStalePrices ? null : anyValued || scopedWallets.length >= 0 ? totalUsd : null,
    availableUsd: hasMissingOrStalePrices ? null : availableUsd,
    lockedUsd: hasMissingOrStalePrices ? null : lockedUsd,
    hasMissingOrStalePrices,
    missingAssets,
    allocations: hasMissingOrStalePrices ? [] : allocations,
  };

  return {
    summary,
    tickerByAsset,
    isLoadingTickers: tickerQueries.some((q) => q.isLoading),
  };
}

export function useDeposits(enabled = true) {
  return useQuery({
    queryKey: walletQueryKeys.deposits,
    queryFn: async () => {
      const data = await walletApi.getDeposits();
      return data.deposits;
    },
    enabled,
  });
}

export function useWithdrawals(enabled = true) {
  return useQuery({
    queryKey: walletQueryKeys.withdrawals,
    queryFn: async () => {
      const data = await walletApi.getWithdrawals();
      return data.withdrawals;
    },
    enabled,
  });
}

export function useCreateDeposit() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: ({
      payload,
      idempotencyKey,
    }: {
      payload: CreateDepositPayload;
      idempotencyKey: string;
    }) => walletApi.createDeposit(payload, idempotencyKey),
    onSuccess: (result) => {
      queryClient.setQueryData<WalletDTO[]>(walletQueryKeys.wallets, (existing) => {
        if (!existing) return [result.wallet];
        const found = existing.some((w) => w.id === result.wallet.id);
        return found
          ? existing.map((w) => (w.id === result.wallet.id ? result.wallet : w))
          : [...existing, result.wallet];
      });
      void queryClient.invalidateQueries({ queryKey: walletQueryKeys.wallets });
      void queryClient.invalidateQueries({ queryKey: walletQueryKeys.deposits });
    },
  });
}

export function useCreateWithdrawal() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: ({
      payload,
      idempotencyKey,
    }: {
      payload: CreateWithdrawalPayload;
      idempotencyKey: string;
    }) => walletApi.createWithdrawal(payload, idempotencyKey),
    onSuccess: (result) => {
      queryClient.setQueryData<WalletDTO[]>(walletQueryKeys.wallets, (existing) => {
        if (!existing) return [result.wallet];
        return existing.map((w) => (w.id === result.wallet.id ? result.wallet : w));
      });
      void queryClient.invalidateQueries({ queryKey: walletQueryKeys.wallets });
      void queryClient.invalidateQueries({ queryKey: walletQueryKeys.withdrawals });
    },
  });
}

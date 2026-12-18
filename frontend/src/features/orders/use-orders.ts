import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { orderApi, formatApiError } from "@/lib/api-client";
import { walletQueryKeys } from "@/features/wallets/use-wallets";
import type { CreateOrderPayload, OrderDTO } from "@/types/order";
import type { WalletDTO, WalletScope } from "@/types/wallet";

export const orderQueryKeys = {
  orders: (symbol: string) => ["orders", symbol.toUpperCase()] as const,
  myTrades: (scope?: WalletScope, symbol?: string) =>
    ["my-trades", scope ?? "ALL", symbol ? symbol.toUpperCase() : "ALL"] as const,
};

export function useUserOrders(symbol: string, enabled: boolean) {
  const normalized = symbol.toUpperCase();
  return useQuery({
    queryKey: orderQueryKeys.orders(normalized),
    queryFn: async () => {
      const data = await orderApi.getOrders({ marketSymbol: normalized });
      return data.orders;
    },
    enabled,
    refetchInterval: enabled ? 10_000 : false,
  });
}

export function useMyTrades(
  enabled: boolean,
  filter?: { scope?: WalletScope; marketSymbol?: string },
) {
  const scope = filter?.scope;
  const marketSymbol = filter?.marketSymbol?.toUpperCase();

  return useQuery({
    queryKey: orderQueryKeys.myTrades(scope, marketSymbol),
    queryFn: async () => {
      const data = await orderApi.getMyTrades({
        limit: 50,
        scope,
        marketSymbol,
      });
      return data.trades.filter((t) => {
        const tradeScope =
          t.scope ?? (t.marketSymbol.endsWith("_VUSD") ? "DEMO" : "STANDARD");
        if (scope && tradeScope !== scope) return false;
        if (marketSymbol && t.marketSymbol.toUpperCase() !== marketSymbol) return false;
        return true;
      });
    },
    enabled,
    refetchInterval: enabled ? 10_000 : false,
  });
}

export function usePlaceOrder(symbol: string) {
  const normalized = symbol.toUpperCase();
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: ({
      payload,
      idempotencyKey,
    }: {
      payload: CreateOrderPayload;
      idempotencyKey: string;
    }) => orderApi.createOrder(payload, idempotencyKey),
    onSuccess: (result) => {
      queryClient.setQueryData<WalletDTO[]>(walletQueryKeys.wallets, (existing) => {
        if (!existing) return [result.wallet];
        const exists = existing.some((w) => w.id === result.wallet.id);
        return exists
          ? existing.map((w) => (w.id === result.wallet.id ? result.wallet : w))
          : [...existing, result.wallet];
      });
      void queryClient.invalidateQueries({ queryKey: walletQueryKeys.wallets });
      void queryClient.invalidateQueries({ queryKey: orderQueryKeys.orders(normalized) });
      void queryClient.invalidateQueries({ queryKey: ["my-trades"] });
    },
  });
}

export function useCancelOrder(symbol: string) {
  const normalized = symbol.toUpperCase();
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (orderId: string) => orderApi.cancelOrder(orderId),
    onSuccess: (result) => {
      queryClient.setQueryData<OrderDTO[]>(
        orderQueryKeys.orders(normalized),
        (existing) =>
          existing?.map((o) => (o.id === result.order.id ? result.order : o)),
      );
      queryClient.setQueryData<WalletDTO[]>(walletQueryKeys.wallets, (existing) => {
        if (!existing) return [result.wallet];
        return existing.map((w) => (w.id === result.wallet.id ? result.wallet : w));
      });
      void queryClient.invalidateQueries({ queryKey: walletQueryKeys.wallets });
      void queryClient.invalidateQueries({ queryKey: orderQueryKeys.orders(normalized) });
    },
    onError: (err) => {
      throw new Error(formatApiError(err, "Unable to cancel order"));
    },
  });
}

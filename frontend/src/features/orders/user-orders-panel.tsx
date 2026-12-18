"use client";

import { useMemo, useState } from "react";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";
import { cn } from "cn";
import { useAuthStore } from "@/features/auth/auth-store";
import {
  useCancelOrder,
  useMyTrades,
  useUserOrders,
} from "@/features/orders/use-orders";
import { useGuestSandboxStore } from "@/stores/guest-sandbox-store";
import type { OrderStatus } from "@/types/order";

type OrdersTab = "open" | "history" | "trades";

function StatusPill({ status }: { status: OrderStatus }) {
  const style =
    status === "FILLED"
      ? "bg-buy/15 text-buy"
      : status === "OPEN" || status === "PARTIALLY_FILLED"
        ? "bg-sky-500/15 text-sky-300"
        : "bg-secondary text-muted-foreground";

  return (
    <span className={cn("rounded px-1.5 py-0.5 font-mono text-[10px] font-semibold", style)}>
      {status}
    </span>
  );
}

export function UserOrdersPanel({ symbol }: { symbol: string }) {
  const normalizedSymbol = symbol.trim().toUpperCase();
  const activeScope = normalizedSymbol.endsWith("_VUSD") ? "DEMO" : "STANDARD";

  const [activeTab, setActiveTab] = useState<OrdersTab>("open");
  const isAuthenticated = useAuthStore((s) => s.isAuthenticated);

  const guestOrders = useGuestSandboxStore((s) => s.orders);
  const guestTrades = useGuestSandboxStore((s) => s.trades);
  const cancelGuestOrder = useGuestSandboxStore((s) => s.cancelOrder);

  const ordersQuery = useUserOrders(normalizedSymbol, isAuthenticated);
  const myTradesQuery = useMyTrades(isAuthenticated, {
    scope: activeScope,
    marketSymbol: normalizedSymbol,
  });
  const cancelOrderMutation = useCancelOrder(normalizedSymbol);
  const [cancellingId, setCancellingId] = useState<string | null>(null);

  const sourceOrders = useMemo(() => {
    if (isAuthenticated) {
      return ordersQuery.data ?? [];
    }
    return guestOrders.filter((o) => o.marketSymbol === normalizedSymbol);
  }, [isAuthenticated, ordersQuery.data, guestOrders, normalizedSymbol]);

  const { openOrders, historyOrders } = useMemo(
    () => ({
      openOrders: sourceOrders.filter(
        (o) => o.status === "OPEN" || o.status === "PARTIALLY_FILLED",
      ),
      historyOrders: sourceOrders.filter(
        (o) => o.status !== "OPEN" && o.status !== "PARTIALLY_FILLED",
      ),
    }),
    [sourceOrders],
  );

  const trades = useMemo(() => {
    if (isAuthenticated) {
      return myTradesQuery.data ?? [];
    }
    return guestTrades.filter((t) => t.marketSymbol === normalizedSymbol);
  }, [isAuthenticated, myTradesQuery.data, guestTrades, normalizedSymbol]);

  async function handleCancel(orderId: string) {
    if (!isAuthenticated) {
      try {
        cancelGuestOrder(orderId);
        toast.success("Dummy order cancelled");
      } catch (error) {
        toast.error(error instanceof Error ? error.message : "Unable to cancel");
      }
      return;
    }

    setCancellingId(orderId);
    try {
      await cancelOrderMutation.mutateAsync(orderId);
      toast.success("Order cancelled");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Unable to cancel order");
    } finally {
      setCancellingId(null);
    }
  }

  return (
    <div className="bg-surface">
      <div className="flex items-center justify-between border-b border-border px-4 py-2 text-xs font-semibold">
        <div className="flex items-center gap-5">
          <button
            type="button"
            onClick={() => setActiveTab("open")}
            className={cn(
              "pb-2 -mb-2 border-b-2 transition-colors",
              activeTab === "open"
                ? "border-buy text-foreground"
                : "border-transparent text-muted-foreground hover:text-foreground",
            )}
          >
            Open Orders ({openOrders.length})
          </button>
          <button
            type="button"
            onClick={() => setActiveTab("history")}
            className={cn(
              "pb-2 -mb-2 border-b-2 transition-colors",
              activeTab === "history"
                ? "border-buy text-foreground"
                : "border-transparent text-muted-foreground hover:text-foreground",
            )}
          >
            Order History ({historyOrders.length})
          </button>
          <button
            type="button"
            onClick={() => setActiveTab("trades")}
            className={cn(
              "pb-2 -mb-2 border-b-2 transition-colors",
              activeTab === "trades"
                ? "border-buy text-foreground"
                : "border-transparent text-muted-foreground hover:text-foreground",
            )}
          >
            Fills ({trades.length})
          </button>
        </div>

        {!isAuthenticated ? (
          <span className="rounded bg-buy/12 px-2 py-0.5 font-mono text-[10px] font-semibold text-buy">
            DUMMY SANDBOX
          </span>
        ) : null}
      </div>

      {activeTab === "open" ? (
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left text-xs">
            <thead>
              <tr className="border-b border-border text-[10px] font-medium uppercase tracking-wider text-muted-foreground">
                <th className="px-4 py-2">Pair</th>
                <th className="px-4 py-2">Side</th>
                <th className="px-4 py-2 text-right">Price</th>
                <th className="px-4 py-2 text-right">Amount</th>
                <th className="px-4 py-2 text-right">Filled</th>
                <th className="px-4 py-2 text-right">Status</th>
                <th className="px-4 py-2 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border font-mono tabular-nums">
              {openOrders.length === 0 ? (
                <tr>
                  <td
                    colSpan={7}
                    className="py-8 text-center font-sans text-xs text-muted-foreground"
                  >
                    No open orders.
                  </td>
                </tr>
              ) : (
                openOrders.map((order) => (
                  <tr key={order.id} className="hover:bg-secondary/40">
                    <td className="px-4 py-2 font-semibold text-foreground">
                      {order.marketSymbol.replace("_", " / ")}
                    </td>
                    <td
                      className={cn(
                        "px-4 py-2 font-semibold",
                        order.side === "BUY" ? "text-buy" : "text-sell",
                      )}
                    >
                      {order.side}
                    </td>
                    <td className="px-4 py-2 text-right text-foreground">{order.price}</td>
                    <td className="px-4 py-2 text-right text-foreground">
                      {order.quantity}
                    </td>
                    <td className="px-4 py-2 text-right text-muted-foreground">
                      {order.filledQuantity}
                    </td>
                    <td className="px-4 py-2 text-right">
                      <StatusPill status={order.status} />
                    </td>
                    <td className="px-4 py-2 text-right">
                      <button
                        type="button"
                        disabled={cancellingId === order.id}
                        onClick={() => void handleCancel(order.id)}
                        className="inline-flex items-center gap-1 rounded bg-sell/12 px-2 py-0.5 font-sans text-[11px] font-semibold text-sell transition-colors hover:bg-sell/20 disabled:opacity-50"
                      >
                        {cancellingId === order.id ? (
                          <Loader2 className="size-3 animate-spin" />
                        ) : null}
                        Cancel
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      ) : activeTab === "history" ? (
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left text-xs">
            <thead>
              <tr className="border-b border-border text-[10px] font-medium uppercase tracking-wider text-muted-foreground">
                <th className="px-4 py-2">Time</th>
                <th className="px-4 py-2">Pair</th>
                <th className="px-4 py-2">Side</th>
                <th className="px-4 py-2 text-right">Price</th>
                <th className="px-4 py-2 text-right">Filled / Qty</th>
                <th className="px-4 py-2 text-right">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border font-mono tabular-nums">
              {historyOrders.length === 0 ? (
                <tr>
                  <td
                    colSpan={6}
                    className="py-8 text-center font-sans text-xs text-muted-foreground"
                  >
                    No order history.
                  </td>
                </tr>
              ) : (
                historyOrders.map((order) => (
                  <tr key={order.id} className="hover:bg-secondary/40">
                    <td className="px-4 py-2 text-muted-foreground">
                      {new Date(order.createdAt).toLocaleTimeString([], {
                        hour12: false,
                        hour: "2-digit",
                        minute: "2-digit",
                        second: "2-digit",
                      })}
                    </td>
                    <td className="px-4 py-2 font-semibold text-foreground">
                      {order.marketSymbol.replace("_", " / ")}
                    </td>
                    <td
                      className={cn(
                        "px-4 py-2 font-semibold",
                        order.side === "BUY" ? "text-buy" : "text-sell",
                      )}
                    >
                      {order.side}
                    </td>
                    <td className="px-4 py-2 text-right text-foreground">{order.price}</td>
                    <td className="px-4 py-2 text-right text-foreground">
                      {order.filledQuantity} / {order.quantity}
                    </td>
                    <td className="px-4 py-2 text-right">
                      <StatusPill status={order.status} />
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
              <tr className="border-b border-border text-[10px] font-medium uppercase tracking-wider text-muted-foreground">
                <th className="px-4 py-2">Time</th>
                <th className="px-4 py-2">Pair</th>
                <th className="px-4 py-2">Side</th>
                <th className="px-4 py-2 text-right">Price</th>
                <th className="px-4 py-2 text-right">Quantity</th>
                <th className="px-4 py-2 text-right">Fee</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border font-mono tabular-nums">
              {trades.length === 0 ? (
                <tr>
                  <td
                    colSpan={6}
                    className="py-8 text-center font-sans text-xs text-muted-foreground"
                  >
                    No fills recorded.
                  </td>
                </tr>
              ) : (
                trades.map((trade) => (
                  <tr key={trade.id} className="hover:bg-secondary/40">
                    <td className="px-4 py-2 text-muted-foreground">
                      {new Date(trade.createdAt).toLocaleTimeString([], {
                        hour12: false,
                        hour: "2-digit",
                        minute: "2-digit",
                        second: "2-digit",
                      })}
                    </td>
                    <td className="px-4 py-2 font-semibold text-foreground">
                      {trade.marketSymbol.replace("_", " / ")}
                    </td>
                    <td
                      className={cn(
                        "px-4 py-2 font-semibold",
                        trade.side === "BUY" ? "text-buy" : "text-sell",
                      )}
                    >
                      {trade.side}
                    </td>
                    <td className="px-4 py-2 text-right text-foreground">{trade.price}</td>
                    <td className="px-4 py-2 text-right text-foreground">
                      {trade.quantity}
                    </td>
                    <td className="px-4 py-2 text-right text-muted-foreground">
                      {trade.fee}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

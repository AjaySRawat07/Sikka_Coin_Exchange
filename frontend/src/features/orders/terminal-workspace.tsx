"use client";

import { useEffect, useState } from "react";
import { Sparkles } from "lucide-react";
import { cn } from "cn";
import { PanelErrorBoundary } from "@/components/layout/panel-error-boundary";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { AiGuidePanel } from "@/features/ai/ai-guide-panel";
import { AiMarketBriefBar } from "@/features/ai/ai-market-brief-bar";
import { ChartPanel } from "@/features/chart/chart-panel";
import { MarketHeaderBar } from "@/features/markets/market-header-bar";
import { OrderBookPanel } from "@/features/orderbook/order-book-panel";
import { useMarketStream } from "@/features/orderbook/use-market-stream";
import {
  OrderForm,
  type OrderDraftSnapshot,
} from "@/features/orders/order-form";
import { UserOrdersPanel } from "@/features/orders/user-orders-panel";
import { useAccountModeStore } from "@/stores/account-mode-store";
import type { OrderSide } from "@/types/order";

type MobileTradeTab = "chart" | "book" | "trades" | "orders" | "ai";
type RightTicketTab = "ticket" | "ai";

export function TerminalWorkspace({ symbol }: { symbol: string }) {
  const normalizedSymbol = symbol.trim().toUpperCase();
  const [priceInput, setPriceInput] = useState("");
  const [priceSelectionSeq, setPriceSelectionSeq] = useState(0);
  const [rightTab, setRightTab] = useState<RightTicketTab>("ticket");
  const [mobileTab, setMobileTab] = useState<MobileTradeTab>("chart");
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [drawerSide, setDrawerSide] = useState<OrderSide>("BUY");
  const [orderDraft, setOrderDraft] = useState<OrderDraftSnapshot>({
    side: "BUY",
    price: "",
    quantity: "",
  });

  const setMode = useAccountModeStore((s) => s.setMode);

  useMarketStream(normalizedSymbol);

  useEffect(() => {
    setMode(normalizedSymbol.endsWith("_VUSD") ? "DEMO" : "STANDARD");
  }, [normalizedSymbol, setMode]);

  const baseSymbol = normalizedSymbol.split("_")[0] ?? "BTC";

  function handleSelectBookPrice(nextPrice: string) {
    setPriceInput(nextPrice);
    setPriceSelectionSeq((n) => n + 1);
    setRightTab("ticket");
  }

  function handleMobileSelectPrice(price: string) {
    handleSelectBookPrice(price);
    setDrawerOpen(true);
  }

  function openMobileOrderSheet(side: OrderSide) {
    setDrawerSide(side);
    setDrawerOpen(true);
  }

  return (
    <div className="mx-auto flex max-w-[1640px] flex-col pb-28 md:pb-16 lg:pb-0">
      <PanelErrorBoundary title="Market Header">
        <MarketHeaderBar symbol={normalizedSymbol} />
      </PanelErrorBoundary>

      {/* Strict 3-Column Desktop Grid: Chart (58%) | Order Book + Tape (20%) | Order Ticket / AI Guide (22%) */}
      <div className="hidden lg:block">
        <div className="grid h-[610px] grid-cols-[58fr_20fr_22fr] gap-px bg-border">
          <div className="flex min-w-0 flex-col overflow-hidden bg-surface">
            <AiMarketBriefBar symbol={normalizedSymbol} />
            <div className="min-h-0 flex-1">
              <PanelErrorBoundary title="Price Chart">
                <ChartPanel symbol={normalizedSymbol} />
              </PanelErrorBoundary>
            </div>
          </div>

          <div className="relative z-20 min-w-0 overflow-visible bg-surface">
            <PanelErrorBoundary title="Order Book">
              <OrderBookPanel onSelectPrice={handleSelectBookPrice} />
            </PanelErrorBoundary>
          </div>

          <div className="relative z-10 flex min-w-0 flex-col overflow-hidden bg-surface">
            {/* Order Ticket / AI Guide Segmented Header */}
            <div className="grid grid-cols-2 border-b border-border px-2 pt-1.5 text-xs font-semibold">
              <button
                type="button"
                onClick={() => setRightTab("ticket")}
                className={cn(
                  "pb-2 border-b-2 transition-colors",
                  rightTab === "ticket"
                    ? "border-buy text-foreground"
                    : "border-transparent text-muted-foreground hover:text-foreground",
                )}
              >
                Order Ticket
              </button>
              <button
                type="button"
                onClick={() => setRightTab("ai")}
                className={cn(
                  "inline-flex items-center justify-center gap-1.5 pb-2 border-b-2 transition-colors",
                  rightTab === "ai"
                    ? "border-buy text-buy"
                    : "border-transparent text-muted-foreground hover:text-foreground",
                )}
              >
                <Sparkles className="size-3 text-buy" />
                <span>AI Guide</span>
              </button>
            </div>

            <div className="min-h-0 flex-1 overflow-hidden">
              {rightTab === "ticket" ? (
                <PanelErrorBoundary title="Order Entry">
                  <OrderForm
                    symbol={normalizedSymbol}
                    price={priceInput}
                    priceSelectionSeq={priceSelectionSeq}
                    onPriceChange={setPriceInput}
                    onDraftChange={setOrderDraft}
                  />
                </PanelErrorBoundary>
              ) : (
                <PanelErrorBoundary title="AI Guide">
                  <AiGuidePanel
                    symbol={normalizedSymbol}
                    orderDraft={orderDraft}
                  />
                </PanelErrorBoundary>
              )}
            </div>
          </div>
        </div>

        <div className="border-t border-border">
          <PanelErrorBoundary title="Orders & Fills">
            <UserOrdersPanel symbol={normalizedSymbol} />
          </PanelErrorBoundary>
        </div>
      </div>

      {/* Mobile & Tablet Trading Layout */}
      <div className="flex flex-col lg:hidden">
        <div className="grid grid-cols-5 border-b border-border bg-surface px-2 py-1.5">
          {(
            [
              { id: "chart", label: "Chart" },
              { id: "book", label: "Book" },
              { id: "trades", label: "Trades" },
              { id: "orders", label: "Orders" },
              { id: "ai", label: "AI Guide" },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setMobileTab(tab.id)}
              className={cn(
                "rounded-md py-1.5 text-[11px] font-semibold transition-colors",
                mobileTab === tab.id
                  ? "bg-buy/12 text-buy"
                  : "text-muted-foreground hover:text-foreground",
              )}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <div className="min-h-[430px]">
          {mobileTab === "chart" ? (
            <div className="flex flex-col">
              <AiMarketBriefBar symbol={normalizedSymbol} />
              <PanelErrorBoundary title="Price Chart">
                <ChartPanel symbol={normalizedSymbol} />
              </PanelErrorBoundary>
            </div>
          ) : mobileTab === "book" ? (
            <PanelErrorBoundary title="Order Book">
              <OrderBookPanel
                onSelectPrice={handleMobileSelectPrice}
                controlledTab="book"
                hideHeaderTabs
              />
            </PanelErrorBoundary>
          ) : mobileTab === "trades" ? (
            <PanelErrorBoundary title="Recent Trades">
              <OrderBookPanel
                onSelectPrice={handleMobileSelectPrice}
                controlledTab="trades"
                hideHeaderTabs
              />
            </PanelErrorBoundary>
          ) : mobileTab === "ai" ? (
            <div className="h-[460px]">
              <PanelErrorBoundary title="AI Guide">
                <AiGuidePanel
                  symbol={normalizedSymbol}
                  orderDraft={orderDraft}
                />
              </PanelErrorBoundary>
            </div>
          ) : (
            <PanelErrorBoundary title="Orders & Fills">
              <UserOrdersPanel symbol={normalizedSymbol} />
            </PanelErrorBoundary>
          )}
        </div>

        <div className="fixed bottom-14 left-0 right-0 z-30 flex gap-2 border-t border-border bg-background/95 px-3 py-2 backdrop-blur-md md:bottom-0">
          <button
            type="button"
            onClick={() => openMobileOrderSheet("BUY")}
            className="h-9 flex-1 rounded-lg bg-buy text-xs font-bold text-primary-foreground"
          >
            Buy {baseSymbol}
          </button>
          <button
            type="button"
            onClick={() => openMobileOrderSheet("SELL")}
            className="h-9 flex-1 rounded-lg bg-sell text-xs font-bold text-white"
          >
            Sell {baseSymbol}
          </button>
        </div>

        <Sheet open={drawerOpen} onOpenChange={setDrawerOpen}>
          <SheetContent
            side="bottom"
            className="max-h-[85vh] overflow-y-auto rounded-t-xl border-border bg-surface p-0"
          >
            <SheetHeader className="border-b border-border px-4 py-3 text-left">
              <SheetTitle className="font-mono text-sm font-bold">
                {normalizedSymbol.replace("_", " / ")}
              </SheetTitle>
              <SheetDescription className="sr-only">
                Place order
              </SheetDescription>
            </SheetHeader>
            <OrderForm
              key={`${normalizedSymbol}-${drawerSide}-${drawerOpen}`}
              symbol={normalizedSymbol}
              price={priceInput}
              priceSelectionSeq={priceSelectionSeq}
              onPriceChange={setPriceInput}
              defaultSide={drawerSide}
              onOrderSuccess={() => setDrawerOpen(false)}
              onDraftChange={setOrderDraft}
            />
          </SheetContent>
        </Sheet>
      </div>
    </div>
  );
}

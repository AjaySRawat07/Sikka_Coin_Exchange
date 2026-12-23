"use client";

import { useEffect, useRef, useState } from "react";
import Decimal from "decimal.js";
import { toast } from "sonner";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { formatGroupedDecimal, toDecimal } from "@/lib/decimal";
import {
  INITIAL_OPEN_ORDERS,
  MOCK_BALANCES,
  MOCK_MARKETS,
  MOCK_ORDER_HISTORY,
  MOCK_USER_FILLS,
  midAtTick,
  tickDirection,
  type MockTimeframe,
  type MockUserOrder,
} from "../_lib/mock-data";
import type { PreviewDirectionId } from "../_lib/preview-config";
import { PreviewNavbar } from "./preview-navbar";
import { PreviewShell } from "./preview-shell";
import { PriceCell, Segmented } from "./primitives/ui-primitives";
import {
  AutoFitOrderBook,
  AutoFitRecentTrades,
  ChartModule,
  OrderTicketModule,
  PairDropdown,
  ResizableOrdersDock,
  type OrderTicketSharedProps,
} from "./terminal/terminal-parts";
import { TerminalA, type DesktopTerminalProps } from "./terminal/terminal-a";
import { TerminalB } from "./terminal/terminal-b";
import { TerminalC } from "./terminal/terminal-c";

type MobileTab = "chart" | "book" | "trades" | "orders";

export function PreviewTerminal({ dir }: { dir: PreviewDirectionId }) {
  const [selectedBase, setSelectedBase] = useState("BTC");
  const [timeframe, setTimeframe] = useState<MockTimeframe>("15m");
  const [groupStep, setGroupStep] = useState("0.50");
  const [ordersTab, setOrdersTab] = useState<"open" | "history" | "fills">("open");
  const [ordersHeight, setOrdersHeight] = useState(192);
  const [mobileTab, setMobileTab] = useState<MobileTab>("chart");
  const [sheetOpen, setSheetOpen] = useState(false);

  const [side, setSide] = useState<"BUY" | "SELL">("BUY");
  const [orderType, setOrderType] = useState<"LIMIT" | "MARKET">("LIMIT");
  const [price, setPrice] = useState("94280.50");
  const [amount, setAmount] = useState("0.1500");
  const [selectedPct, setSelectedPct] = useState(15);

  const [demoOrders, setDemoOrders] = useState<MockUserOrder[]>(
    INITIAL_OPEN_ORDERS.DEMO,
  );
  const [spotOrders, setSpotOrders] = useState<MockUserOrder[]>(
    INITIAL_OPEN_ORDERS.STANDARD,
  );
  const [customTickSeq, setCustomTickSeq] = useState(0);

  const desktopAmountRef = useRef<HTMLInputElement | null>(null);

  // Allow PreviewDock or verification scripts to trigger a deterministic price tick without polluting UI chrome
  useEffect(() => {
    const onTick = () => setCustomTickSeq((s) => s + 1);
    window.addEventListener("dp:tick", onTick);
    return () => window.removeEventListener("dp:tick", onTick);
  }, []);

  const activeMarket =
    MOCK_MARKETS.find((m) => m.base === selectedBase) ?? MOCK_MARKETS[0]!;

  function handleSelectMarket(base: string) {
    const found = MOCK_MARKETS.find((m) => m.base === base);
    if (!found) return;
    setSelectedBase(found.base);
    setPrice(found.price);
    setAmount("");
    setSelectedPct(0);
  }

  return (
    <PreviewShell dir={dir} screen="trade">
      {({
        theme,
        mode,
        feedState,
        panelStatus,
        setPanelStatus,
        tickSeq: shellTickSeq,
        clean,
        toggleTheme,
        toggleMode,
      }) => {
        const totalTickSeq = shellTickSeq + customTickSeq;
        const quote = mode === "DEMO" ? "VUSD" : "USDT";
        const pairLabel = `${activeMarket.base} / ${quote}`;
        const balances = MOCK_BALANCES[mode];
        const openOrders = mode === "DEMO" ? demoOrders : spotOrders;
        const setOpenOrders = mode === "DEMO" ? setDemoOrders : setSpotOrders;
        const historyOrders = MOCK_ORDER_HISTORY[mode];
        const fills = MOCK_USER_FILLS[mode];

        const midDec = midAtTick(activeMarket, totalTickSeq);
        const midFormatted = formatGroupedDecimal(midDec, activeMarket.tickDecimals);
        const tDir = tickDirection(activeMarket, totalTickSeq);
        const pct24h = toDecimal(activeMarket.changePct24h);
        const is24hUp = pct24h ? pct24h.gte(0) : true;

        const availBal =
          side === "BUY" ? balances.quoteAvailable : balances.baseAvailable;

        function handlePickPrice(pricePlain: string) {
          setPrice(pricePlain);
          setOrderType("LIMIT");
          if (typeof window !== "undefined" && window.innerWidth < 1280) {
            setSheetOpen(true);
          }
        }

        function handleSelectPct(pct: number) {
          setSelectedPct(pct);
          if (pct <= 0) {
            setAmount("");
            return;
          }
          const avail = toDecimal(availBal);
          const refPrice = toDecimal(
            orderType === "MARKET" ? midDec : price || midDec,
          );
          if (!avail || !refPrice || refPrice.lte(0)) return;
          const frac = new Decimal(pct).div(100);
          const nextQty =
            side === "SELL"
              ? avail.mul(frac)
              : avail.mul(frac).div(refPrice.mul("1.001"));
          setAmount(nextQty.toFixed(activeMarket.qtyDecimals));
        }

        function handleSubmitOrder() {
          const qtyDec = toDecimal(amount);
          const priceDec = toDecimal(orderType === "MARKET" ? midDec : price);
          if (!qtyDec || qtyDec.lte(0) || !priceDec || priceDec.lte(0)) return;

          const formattedPrice = formatGroupedDecimal(
            priceDec,
            activeMarket.tickDecimals,
          );
          const formattedQty = qtyDec.toFixed(activeMarket.qtyDecimals);

          if (orderType === "MARKET") {
            toast.success(
              `Filled ${side} ${formattedQty} ${activeMarket.base} @ ${formattedPrice}`,
            );
          } else {
            const nextOrder: MockUserOrder = {
              id: `ord-${openOrders.length + 20}`,
              pair: pairLabel,
              side,
              price: formattedPrice,
              amount: formattedQty,
              filled: "0.0000",
              status: "OPEN",
              time: "09:14:00",
            };
            setOpenOrders((prev) => [nextOrder, ...prev]);
            toast.success(
              `Order open: ${side} ${formattedQty} ${activeMarket.base} @ ${formattedPrice}`,
            );
          }
          setAmount("");
          setSelectedPct(0);
          setSheetOpen(false);
        }

        function handleCancelOrder(id: string) {
          setOpenOrders((prev) => prev.filter((o) => o.id !== id));
          toast.info("Order cancelled");
        }

        const ticketProps: OrderTicketSharedProps = {
          dir,
          theme,
          mode,
          market: activeMarket,
          side,
          onSideChange: (s) => {
            setSide(s);
            setSelectedPct(0);
          },
          orderType,
          onOrderTypeChange: setOrderType,
          price,
          onPriceChange: setPrice,
          amount,
          onAmountChange: (v) => {
            setAmount(v);
            setSelectedPct(0);
          },
          selectedPct,
          onSelectPct: handleSelectPct,
          midFormatted,
          idPrefix: "desk",
          onSubmit: handleSubmitOrder,
          amountInputRef: desktopAmountRef,
        };

        const desktopProps: DesktopTerminalProps = {
          dir,
          theme,
          mode,
          market: activeMarket,
          pairLabel,
          quote,
          midDecimal: midDec,
          midFormatted,
          tickDir: tDir,
          tickSeq: totalTickSeq,
          timeframe,
          onTimeframeChange: setTimeframe,
          groupStep,
          onGroupStepChange: setGroupStep,
          onSelectPair: handleSelectMarket,
          onPickPrice: handlePickPrice,
          ticketProps,
          ordersHeight,
          onOrdersHeightChange: setOrdersHeight,
          ordersTab,
          onOrdersTabChange: setOrdersTab,
          openOrders,
          historyOrders,
          fills,
          onCancelOrder: handleCancelOrder,
          onNewOrder: () => desktopAmountRef.current?.focus(),
          panelStatus,
          onRetry: () => setPanelStatus("ready"),
        };

        const ticketVariant =
          dir === "a" ? "compact" : dir === "b" ? "card" : "ledger";

        return (
          <div className="flex h-dvh flex-col overflow-hidden bg-background">
            <PreviewNavbar
              dir={dir}
              theme={theme}
              mode={mode}
              feedState={feedState}
              variant="trade"
              clean={clean}
              onToggleTheme={toggleTheme}
              onToggleMode={toggleMode}
              onSelectPair={handleSelectMarket}
            />

            {/* DESKTOP (>= 1280px): 3 structurally different viewport-fit terminals */}
            <main className="flex min-h-0 flex-1 flex-col overflow-hidden">
              {dir === "a" ? (
                <TerminalA {...desktopProps} />
              ) : dir === "b" ? (
                <TerminalB {...desktopProps} />
              ) : (
                <TerminalC {...desktopProps} />
              )}

              {/* MOBILE & TABLET (< 1280px): Sticky Price Strip + Full-Height Tabs + Sticky Buy/Sell + Sheet */}
              <div className="flex min-h-0 flex-1 flex-col overflow-hidden xl:hidden">
                {/* Sticky Price Context Strip */}
                <div className="flex shrink-0 items-center justify-between gap-2 border-b border-border bg-surface px-3 py-2">
                  <div className="flex min-w-0 items-center gap-2">
                    <PairDropdown
                      dir={dir}
                      theme={theme}
                      pairLabel={pairLabel}
                      quote={quote}
                      onSelect={handleSelectMarket}
                      size="sm"
                    />
                    <PriceCell
                      value={midFormatted}
                      direction={tDir}
                      size="lg"
                      flashKey={totalTickSeq}
                      className="min-w-[110px]"
                    />
                  </div>
                  <div className="flex shrink-0 items-center gap-2 text-right">
                    <PriceCell
                      value={activeMarket.changePct24h}
                      delta={`${activeMarket.changePct24h}%`}
                      direction={is24hUp ? "up" : "down"}
                      size="sm"
                    />
                    <span className="dp-mono hidden text-[11px] text-muted-foreground sm:inline">
                      {activeMarket.spreadBps} bps
                    </span>
                  </div>
                </div>

                {/* Full-width Tab Strip */}
                <div className="shrink-0 border-b border-border bg-surface px-2 py-1.5">
                  <Segmented
                    ariaLabel="Mobile trade panels"
                    variant="pill"
                    options={[
                      { id: "chart", label: "Chart" },
                      { id: "book", label: "Book" },
                      { id: "trades", label: "Trades" },
                      { id: "orders", label: "Orders" },
                    ]}
                    value={mobileTab}
                    onChange={setMobileTab}
                    className="w-full"
                  />
                </div>

                {/* Full-Height Active Panel (fills cleanly to sticky Buy/Sell bar, zero dead gap) */}
                <div className="min-h-0 flex-1 overflow-hidden">
                  {mobileTab === "chart" ? (
                    <ChartModule
                      dir={dir}
                      theme={theme}
                      market={activeMarket}
                      timeframe={timeframe}
                      onTimeframeChange={setTimeframe}
                      midDecimal={midDec}
                      panelStatus={panelStatus}
                      onRetry={() => setPanelStatus("ready")}
                    />
                  ) : mobileTab === "book" ? (
                    <AutoFitOrderBook
                      dir={dir}
                      theme={theme}
                      market={activeMarket}
                      midDecimal={midDec}
                      midFormatted={midFormatted}
                      tickDir={tDir}
                      tickSeq={totalTickSeq}
                      groupStep={groupStep}
                      onGroupStepChange={setGroupStep}
                      onSelectPrice={handlePickPrice}
                      panelStatus={panelStatus}
                      onRetry={() => setPanelStatus("ready")}
                      ruled={dir === "c"}
                    />
                  ) : mobileTab === "trades" ? (
                    <AutoFitRecentTrades
                      dir={dir}
                      market={activeMarket}
                      onSelectPrice={handlePickPrice}
                      panelStatus={panelStatus}
                      onRetry={() => setPanelStatus("ready")}
                      ruled={dir === "c"}
                    />
                  ) : (
                    <ResizableOrdersDock
                      resizable={false}
                      openOrders={openOrders}
                      historyOrders={historyOrders}
                      fills={fills}
                      activeTab={ordersTab}
                      onTabChange={setOrdersTab}
                      onCancelOrder={handleCancelOrder}
                      onNewOrder={() => {
                        setSide("BUY");
                        setSheetOpen(true);
                      }}
                      panelStatus={panelStatus}
                      onRetry={() => setPanelStatus("ready")}
                      className="h-full border-t-0"
                    />
                  )}
                </div>

                {/* Sticky Buy / Sell Bar (44px tall buttons, solid surface, zero blur) */}
                <div className="flex shrink-0 gap-2 border-t border-border bg-surface px-3 py-2.5">
                  <button
                    type="button"
                    onClick={() => {
                      setSide("BUY");
                      setSheetOpen(true);
                    }}
                    className="dp-focus dp-radius h-11 flex-1 bg-buy text-[14px] font-semibold text-[var(--buy-foreground)]"
                  >
                    Buy {activeMarket.base}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setSide("SELL");
                      setSheetOpen(true);
                    }}
                    className="dp-focus dp-radius h-11 flex-1 bg-sell text-[14px] font-semibold text-[var(--sell-foreground)]"
                  >
                    Sell {activeMarket.base}
                  </button>
                </div>

                <Sheet open={sheetOpen} onOpenChange={setSheetOpen}>
                  <SheetContent
                    side="bottom"
                    data-dp-dir={dir}
                    data-dp-theme={theme}
                    className="dp-root max-h-[86vh] overflow-y-auto rounded-t-xl border-t border-border bg-surface p-0 text-foreground"
                  >
                    <SheetHeader className="border-b border-border px-4 py-3 text-left">
                      <SheetTitle className="dp-mono text-[14px] font-semibold text-foreground">
                        {pairLabel}
                      </SheetTitle>
                      <SheetDescription className="sr-only">
                        Order ticket
                      </SheetDescription>
                    </SheetHeader>
                    <OrderTicketModule
                      {...ticketProps}
                      variant={ticketVariant}
                      idPrefix="sheet"
                      amountInputRef={undefined}
                    />
                  </SheetContent>
                </Sheet>
              </div>
            </main>
          </div>
        );
      }}
    </PreviewShell>
  );
}

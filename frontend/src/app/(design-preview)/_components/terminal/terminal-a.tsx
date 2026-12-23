"use client";

import type Decimal from "decimal.js";
import { formatGroupedDecimal, toDecimal } from "@/lib/decimal";
import type {
  MockMarketPair,
  MockTimeframe,
  MockUserFill,
  MockUserOrder,
} from "../../_lib/mock-data";
import type {
  PreviewDirectionId,
  PreviewMode,
  PreviewTheme,
} from "../../_lib/preview-config";
import { PriceCell, Stat } from "../primitives/ui-primitives";
import {
  AutoFitOrderBook,
  AutoFitRecentTrades,
  ChartModule,
  OrderTicketModule,
  PairDropdown,
  ResizableOrdersDock,
  type OrderTicketSharedProps,
  type PanelStatus,
} from "./terminal-parts";

export interface DesktopTerminalProps {
  dir: PreviewDirectionId;
  theme: PreviewTheme;
  mode: PreviewMode;
  market: MockMarketPair;
  pairLabel: string;
  quote: string;
  midDecimal: Decimal;
  midFormatted: string;
  tickDir: "up" | "down";
  tickSeq: number;
  timeframe: MockTimeframe;
  onTimeframeChange: (tf: MockTimeframe) => void;
  groupStep: string;
  onGroupStepChange: (v: string) => void;
  onSelectPair: (base: string) => void;
  onPickPrice: (pricePlain: string) => void;
  ticketProps: OrderTicketSharedProps;
  ordersHeight: number;
  onOrdersHeightChange: (h: number) => void;
  ordersTab: "open" | "history" | "fills";
  onOrdersTabChange: (t: "open" | "history" | "fills") => void;
  openOrders: MockUserOrder[];
  historyOrders: MockUserOrder[];
  fills: MockUserFill[];
  onCancelOrder: (id: string) => void;
  onNewOrder: () => void;
  panelStatus: PanelStatus;
  onRetry: () => void;
}

/**
 * Direction A — Bullion Terminal
 * Dense professional desk: flush 1px hairline rules, 20px rows,
 * Chart | Full-Height Auto-Fit Book | Compact Ticket + Live Trades Tape.
 */
export function TerminalA(p: DesktopTerminalProps) {
  const pct = toDecimal(p.market.changePct24h);
  const is24hUp = pct ? pct.gte(0) : true;

  return (
    <div className="hidden min-h-0 flex-1 flex-col overflow-hidden xl:flex">
      {/* Compact 48px single-row stat header */}
      <div className="flex h-12 shrink-0 items-center justify-between gap-4 border-b border-border bg-surface px-3">
        <div className="flex min-w-0 items-center gap-5">
          <PairDropdown
            dir={p.dir}
            theme={p.theme}
            pairLabel={p.pairLabel}
            quote={p.quote}
            onSelect={p.onSelectPair}
          />

          <span className="h-5 w-px bg-border" />

          <PriceCell
            value={p.midFormatted}
            direction={p.tickDir}
            size="lg"
            flashKey={p.tickSeq}
            testId="header-mid-price"
            className="min-w-[126px]"
          />

          <div className="flex items-center gap-5">
            <Stat
              label="24h"
              value={
                <PriceCell
                  value={p.market.changePct24h}
                  delta={`${p.market.changePct24h}%`}
                  direction={is24hUp ? "up" : "down"}
                  size="sm"
                />
              }
            />
            <Stat
              label="High"
              value={formatGroupedDecimal(p.market.high24h, p.market.tickDecimals)}
            />
            <Stat
              label="Low"
              value={formatGroupedDecimal(p.market.low24h, p.market.tickDecimals)}
            />
            <Stat
              label="Spread"
              value={`${p.market.spread} (${p.market.spreadBps} bps)`}
            />
          </div>
        </div>
      </div>

      {/* Flush 3-column workstation filling remaining viewport height */}
      <div className="grid min-h-0 flex-1 grid-cols-[minmax(0,1fr)_288px_312px] gap-px overflow-hidden bg-border">
        <ChartModule
          dir={p.dir}
          theme={p.theme}
          market={p.market}
          timeframe={p.timeframe}
          onTimeframeChange={p.onTimeframeChange}
          midDecimal={p.midDecimal}
          panelStatus={p.panelStatus}
          onRetry={p.onRetry}
        />

        <AutoFitOrderBook
          dir={p.dir}
          theme={p.theme}
          market={p.market}
          midDecimal={p.midDecimal}
          midFormatted={p.midFormatted}
          tickDir={p.tickDir}
          tickSeq={p.tickSeq}
          groupStep={p.groupStep}
          onGroupStepChange={p.onGroupStepChange}
          onSelectPrice={p.onPickPrice}
          panelStatus={p.panelStatus}
          onRetry={p.onRetry}
        />

        {/* Ticket at natural height on top + Trades tape cleanly filling remaining height */}
        <div className="flex min-h-0 flex-col gap-px overflow-hidden bg-border">
          <OrderTicketModule
            {...p.ticketProps}
            variant="compact"
            className="shrink-0"
          />
          <AutoFitRecentTrades
            dir={p.dir}
            market={p.market}
            onSelectPrice={p.onPickPrice}
            panelStatus={p.panelStatus}
            onRetry={p.onRetry}
            className="min-h-0 flex-1"
          />
        </div>
      </div>

      <ResizableOrdersDock
        height={p.ordersHeight}
        onHeightChange={p.onOrdersHeightChange}
        openOrders={p.openOrders}
        historyOrders={p.historyOrders}
        fills={p.fills}
        activeTab={p.ordersTab}
        onTabChange={p.onOrdersTabChange}
        onCancelOrder={p.onCancelOrder}
        onNewOrder={p.onNewOrder}
        panelStatus={p.panelStatus}
        onRetry={p.onRetry}
      />
    </div>
  );
}

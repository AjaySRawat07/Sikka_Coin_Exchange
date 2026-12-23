"use client";

import { formatGroupedDecimal, toDecimal } from "@/lib/decimal";
import { PriceCell, Stat } from "../primitives/ui-primitives";
import {
  AccountBalancesCard,
  AutoFitOrderBook,
  AutoFitRecentTrades,
  ChartModule,
  OrderTicketModule,
  PairDropdown,
  ResizableOrdersDock,
} from "./terminal-parts";
import type { DesktopTerminalProps } from "./terminal-a";

/**
 * Direction C — Paper Ledger
 * Light-first editorial calm: 28px hero price left, stat table right,
 * Chart above two side-by-side ruled tables (Book | Trades), horizontal ledger ticket + Balances on right.
 */
export function TerminalC(p: DesktopTerminalProps) {
  const pct = toDecimal(p.market.changePct24h);
  const is24hUp = pct ? pct.gte(0) : true;

  return (
    <div className="hidden min-h-0 flex-1 flex-col overflow-hidden xl:flex">
      {/* Editorial 60px Header: Big 28px price left, ruled stat table right */}
      <div className="flex h-[60px] shrink-0 items-center justify-between gap-6 border-b border-border bg-surface px-4">
        <div className="flex items-center gap-4">
          <PairDropdown
            dir={p.dir}
            theme={p.theme}
            pairLabel={p.pairLabel}
            quote={p.quote}
            onSelect={p.onSelectPair}
            size="lg"
          />
          <span className="h-7 w-px bg-border" />
          <PriceCell
            value={p.midFormatted}
            direction={p.tickDir}
            size="xl"
            flashKey={p.tickSeq}
            testId="header-mid-price"
            className="min-w-[168px]"
          />
        </div>

        <div className="flex items-center gap-4">
          <Stat
            variant="cell"
            label="24h Change"
            value={
              <PriceCell
                value={p.market.changePct24h}
                delta={`${p.market.changePct24h}%`}
                direction={is24hUp ? "up" : "down"}
                size="md"
              />
            }
          />
          <Stat
            variant="cell"
            label="24h High"
            value={formatGroupedDecimal(p.market.high24h, p.market.tickDecimals)}
          />
          <Stat
            variant="cell"
            label="24h Low"
            value={formatGroupedDecimal(p.market.low24h, p.market.tickDecimals)}
          />
          <Stat
            variant="cell"
            label="Spread"
            value={`${p.market.spreadBps} bps`}
          />
        </div>
      </div>

      {/* Main Split: Left (Chart over side-by-side ruled Book & Trades) | Right (Ledger Ticket + Balances) */}
      <div className="grid min-h-0 flex-1 grid-cols-[minmax(0,1fr)_348px] gap-px overflow-hidden bg-border">
        <div className="flex min-h-0 flex-col gap-px overflow-hidden bg-border">
          <ChartModule
            dir={p.dir}
            theme={p.theme}
            market={p.market}
            timeframe={p.timeframe}
            onTimeframeChange={p.onTimeframeChange}
            midDecimal={p.midDecimal}
            panelStatus={p.panelStatus}
            onRetry={p.onRetry}
            className="min-h-0 flex-[56]"
          />

          {/* Side-by-side ruled Book (Bids|Asks) and Trades below chart */}
          <div className="grid min-h-0 flex-[44] grid-cols-[1.18fr_0.82fr] gap-px overflow-hidden bg-border">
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
              ruled
              splitHorizontal
              showMidBar={false}
            />
            <AutoFitRecentTrades
              dir={p.dir}
              market={p.market}
              onSelectPrice={p.onPickPrice}
              panelStatus={p.panelStatus}
              onRetry={p.onRetry}
              ruled
            />
          </div>
        </div>

        {/* Right: Airy Horizontal-Form Ticket + Ruled Balances Ledger */}
        <div className="flex min-h-0 flex-col gap-px overflow-hidden bg-border">
          <OrderTicketModule
            {...p.ticketProps}
            variant="ledger"
            className="shrink-0"
          />
          <AccountBalancesCard
            mode={p.mode}
            market={p.market}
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

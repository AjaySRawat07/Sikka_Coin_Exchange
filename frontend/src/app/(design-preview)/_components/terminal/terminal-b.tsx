"use client";

import { useState } from "react";
import { formatGroupedDecimal, toDecimal } from "@/lib/decimal";
import { useMediaQuery } from "../../_lib/preview-hooks";
import { PriceCell, Segmented, Stat } from "../primitives/ui-primitives";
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
 * Direction B — Volt Workspace
 * Floating 10px cards with 8px gaps, hero price chip + stat pills,
 * side-by-side Book & Trades at >=1600px, card ticket with % slider + Balances card.
 */
export function TerminalB(p: DesktopTerminalProps) {
  const [midTab, setMidTab] = useState<"book" | "trades">("book");
  const isWide = useMediaQuery("(min-width: 1600px)");
  const pct = toDecimal(p.market.changePct24h);
  const is24hUp = pct ? pct.gte(0) : true;

  return (
    <div className="hidden min-h-0 flex-1 flex-col gap-2 overflow-hidden bg-background p-2 xl:flex">
      {/* Floating Header Card with Hero Price Chip + Stat Pills */}
      <div className="dp-radius flex h-12 shrink-0 items-center justify-between gap-4 border border-border bg-surface px-3">
        <div className="flex min-w-0 items-center gap-3">
          <PairDropdown
            dir={p.dir}
            theme={p.theme}
            pairLabel={p.pairLabel}
            quote={p.quote}
            onSelect={p.onSelectPair}
            size="lg"
          />

          {/* Hero Price Chip */}
          <div className="dp-radius flex items-center gap-2.5 border border-border bg-elevated px-3 py-1.5">
            <PriceCell
              value={p.midFormatted}
              direction={p.tickDir}
              size="lg"
              flashKey={p.tickSeq}
              testId="header-mid-price"
              className="min-w-[126px]"
            />
            <span className="h-4 w-px bg-border" />
            <PriceCell
              value={p.market.changePct24h}
              delta={`${p.market.changePct24h}%`}
              direction={is24hUp ? "up" : "down"}
              size="sm"
            />
          </div>
        </div>

        <div className="flex items-center gap-2">
          <Stat
            variant="pill"
            label="High"
            value={formatGroupedDecimal(p.market.high24h, p.market.tickDecimals)}
          />
          <Stat
            variant="pill"
            label="Low"
            value={formatGroupedDecimal(p.market.low24h, p.market.tickDecimals)}
          />
          <Stat
            variant="pill"
            label="Spread"
            value={`${p.market.spreadBps} bps`}
          />
        </div>
      </div>

      {/* Modular Floating Cards Grid (3 cols at 1280, 4 cols with side-by-side Book & Trades at >=1600) */}
      <div
        className={
          isWide
            ? "grid min-h-0 flex-1 grid-cols-[minmax(0,1fr)_280px_236px_328px] gap-2 overflow-hidden"
            : "grid min-h-0 flex-1 grid-cols-[minmax(0,1fr)_296px_328px] gap-2 overflow-hidden"
        }
      >
        <ChartModule
          dir={p.dir}
          theme={p.theme}
          market={p.market}
          timeframe={p.timeframe}
          onTimeframeChange={p.onTimeframeChange}
          midDecimal={p.midDecimal}
          panelStatus={p.panelStatus}
          onRetry={p.onRetry}
          className="dp-radius overflow-hidden border border-border"
        />

        {isWide ? (
          <>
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
              className="dp-radius overflow-hidden border border-border"
            />
            <AutoFitRecentTrades
              dir={p.dir}
              market={p.market}
              onSelectPrice={p.onPickPrice}
              panelStatus={p.panelStatus}
              onRetry={p.onRetry}
              className="dp-radius overflow-hidden border border-border"
            />
          </>
        ) : (
          <div className="dp-radius flex min-h-0 flex-col overflow-hidden border border-border bg-surface">
            {midTab === "book" ? (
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
                headerSlot={
                  <Segmented
                    ariaLabel="Book or trades"
                    variant="pill"
                    options={[
                      { id: "book", label: "Book" },
                      { id: "trades", label: "Trades" },
                    ]}
                    value={midTab}
                    onChange={setMidTab}
                  />
                }
              />
            ) : (
              <AutoFitRecentTrades
                dir={p.dir}
                market={p.market}
                onSelectPrice={p.onPickPrice}
                panelStatus={p.panelStatus}
                onRetry={p.onRetry}
                headerSlot={
                  <Segmented
                    ariaLabel="Book or trades"
                    variant="pill"
                    options={[
                      { id: "book", label: "Book" },
                      { id: "trades", label: "Trades" },
                    ]}
                    value={midTab}
                    onChange={setMidTab}
                  />
                }
              />
            )}
          </div>
        )}

        {/* Right column: Ticket card at natural height + Balances card filling remainder */}
        <div className="flex min-h-0 flex-col gap-2 overflow-hidden">
          <OrderTicketModule
            {...p.ticketProps}
            variant="card"
            className="dp-radius shrink-0 border border-border"
          />
          <AccountBalancesCard
            mode={p.mode}
            market={p.market}
            className="dp-radius min-h-0 flex-1 overflow-hidden border border-border"
          />
        </div>
      </div>

      <ResizableOrdersDock
        floating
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

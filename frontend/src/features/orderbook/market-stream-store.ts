import { create } from "zustand";
import type {
  MarketDTO,
  OrderBookDTO,
  PublicTradeDTO,
  TickerDTO,
} from "@/types/market";
import type { WsConnectionStatus } from "@/types/ws";

const MAX_RECENT_TRADES = 50;

function parseSequence(value: string | null | undefined): bigint | null {
  if (!value) return null;
  try {
    return BigInt(value);
  } catch {
    return null;
  }
}

interface MarketStreamState {
  activeSymbol: string | null;
  market: MarketDTO | null;
  ticker: TickerDTO | null;
  orderBook: OrderBookDTO | null;
  recentTrades: PublicTradeDTO[];
  lastTradeSequence: string | null;
  wsStatus: WsConnectionStatus;
  gapResyncRequestedAt: number;
  setWsStatus: (status: WsConnectionStatus) => void;
  setMarket: (symbol: string, market: MarketDTO | null) => void;
  hydrateOrderBook: (symbol: string, snapshot: OrderBookDTO) => void;
  hydrateTrades: (symbol: string, trades: PublicTradeDTO[]) => void;
  applyOrderBookSnapshot: (symbol: string, snapshot: OrderBookDTO) => void;
  applyTrade: (symbol: string, trade: PublicTradeDTO) => { gapDetected: boolean };
  applyTicker: (symbol: string, ticker: TickerDTO) => void;
  resetForSymbol: (symbol: string) => void;
}

export const useMarketStreamStore = create<MarketStreamState>((set, get) => ({
  activeSymbol: null,
  market: null,
  ticker: null,
  orderBook: null,
  recentTrades: [],
  lastTradeSequence: null,
  wsStatus: "disconnected",
  gapResyncRequestedAt: 0,

  setWsStatus: (wsStatus) => set({ wsStatus }),

  resetForSymbol: (symbol) => {
    const normalized = symbol.toUpperCase();
    if (get().activeSymbol === normalized) {
      return;
    }
    set({
      activeSymbol: normalized,
      market: null,
      ticker: null,
      orderBook: null,
      recentTrades: [],
      lastTradeSequence: null,
    });
  },

  setMarket: (symbol, market) => {
    if (get().activeSymbol !== symbol.toUpperCase()) return;
    set({ market });
  },

  hydrateOrderBook: (symbol, snapshot) => {
    if (get().activeSymbol !== symbol.toUpperCase()) return;
    set({ orderBook: snapshot });
  },

  hydrateTrades: (symbol, trades) => {
    if (get().activeSymbol !== symbol.toUpperCase()) return;
    const sorted = [...trades]
      .sort((a, b) => {
        const seqA = parseSequence(a.sequence) ?? BigInt(0);
        const seqB = parseSequence(b.sequence) ?? BigInt(0);
        return seqB > seqA ? 1 : seqB < seqA ? -1 : 0;
      })
      .slice(0, MAX_RECENT_TRADES);

    set({
      recentTrades: sorted,
      lastTradeSequence: sorted[0]?.sequence ?? null,
    });
  },

  applyOrderBookSnapshot: (symbol, snapshot) => {
    if (get().activeSymbol !== symbol.toUpperCase()) return;
    const current = get().orderBook;
    const currentSeq = parseSequence(current?.lastSequence);
    const incomingSeq = parseSequence(snapshot.lastSequence);

    // Note: cancellations reuse the latest order sequence, so only strictly older snapshots drop.
    if (currentSeq !== null && incomingSeq !== null && incomingSeq < currentSeq) {
      return;
    }

    set({ orderBook: snapshot });
  },

  applyTrade: (symbol, trade) => {
    if (get().activeSymbol !== symbol.toUpperCase()) {
      return { gapDetected: false };
    }

    const currentTrades = get().recentTrades;
    const currentSeq = parseSequence(get().lastTradeSequence);
    const incomingSeq = parseSequence(trade.sequence);

    if (currentSeq !== null && incomingSeq !== null) {
      if (incomingSeq <= currentSeq) {
        return { gapDetected: false };
      }
      if (incomingSeq > currentSeq + BigInt(1)) {
        set({ gapResyncRequestedAt: Date.now() });
        return { gapDetected: true };
      }
    }

    if (currentTrades.some((t) => t.id === trade.id)) {
      return { gapDetected: false };
    }

    const nextTrades = [trade, ...currentTrades].slice(0, MAX_RECENT_TRADES);
    set({
      recentTrades: nextTrades,
      lastTradeSequence: trade.sequence,
    });
    return { gapDetected: false };
  },

  applyTicker: (symbol, ticker) => {
    if (get().activeSymbol !== symbol.toUpperCase()) return;
    set({ ticker });
  },
}));

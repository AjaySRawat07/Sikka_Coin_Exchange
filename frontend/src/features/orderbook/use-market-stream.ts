"use client";

import { useCallback, useEffect } from "react";
import { useAuthStore } from "@/features/auth/auth-store";
import { useMarketStreamStore } from "@/features/orderbook/market-stream-store";
import { marketApi } from "@/lib/api-client";
import { exchangeWsClient } from "@/lib/ws-client";
import { useGuestSandboxStore } from "@/stores/guest-sandbox-store";

const FALLBACK_POLL_INTERVAL_MS = 3_000;

export function useWsConnectionStatus() {
  const wsStatus = useMarketStreamStore((s) => s.wsStatus);
  const setWsStatus = useMarketStreamStore((s) => s.setWsStatus);

  useEffect(() => {
    return exchangeWsClient.onStatusChange(setWsStatus);
  }, [setWsStatus]);

  return wsStatus;
}

function tryMatchGuestRestingOrders(symbol: string) {
  if (useAuthStore.getState().isAuthenticated) return;
  if (!symbol.endsWith("_VUSD")) return;
  const stream = useMarketStreamStore.getState();
  const bestBid = stream.orderBook?.bids[0]?.[0] ?? stream.ticker?.bestBid ?? null;
  const bestAsk = stream.orderBook?.asks[0]?.[0] ?? stream.ticker?.bestAsk ?? null;
  if (!bestBid && !bestAsk) return;

  useGuestSandboxStore.getState().matchRestingOrders({
    marketSymbol: symbol,
    bestBid,
    bestAsk,
    quotePrecision: stream.market?.quoteAsset.precision ?? 2,
    takerFeeRate: stream.market?.fees.takerFeeRate ?? "0.001",
  });
}

export function useMarketStream(rawSymbol: string) {
  const symbol = rawSymbol.trim().toUpperCase();
  const wsStatus = useWsConnectionStatus();

  const resetForSymbol = useMarketStreamStore((s) => s.resetForSymbol);
  const setMarket = useMarketStreamStore((s) => s.setMarket);
  const hydrateOrderBook = useMarketStreamStore((s) => s.hydrateOrderBook);
  const hydrateTrades = useMarketStreamStore((s) => s.hydrateTrades);
  const applyOrderBookSnapshot = useMarketStreamStore((s) => s.applyOrderBookSnapshot);
  const applyTrade = useMarketStreamStore((s) => s.applyTrade);
  const applyTicker = useMarketStreamStore((s) => s.applyTicker);

  const fetchSnapshot = useCallback(async () => {
    const [marketRes, bookRes, tradesRes] = await Promise.allSettled([
      marketApi.getMarketBySymbol(symbol),
      marketApi.getOrderBook(symbol, 20),
      marketApi.getRecentTrades(symbol, 50),
    ]);

    if (marketRes.status === "fulfilled") {
      setMarket(symbol, marketRes.value.market);
      if (marketRes.value.ticker) {
        applyTicker(symbol, marketRes.value.ticker);
      }
    }
    if (bookRes.status === "fulfilled") {
      hydrateOrderBook(symbol, bookRes.value);
    }
    if (tradesRes.status === "fulfilled") {
      hydrateTrades(symbol, tradesRes.value.trades);
    }
    tryMatchGuestRestingOrders(symbol);
  }, [symbol, setMarket, applyTicker, hydrateOrderBook, hydrateTrades]);

  useEffect(() => {
    resetForSymbol(symbol);
    let cancelled = false;

    void fetchSnapshot();

    const unsubBook = exchangeWsClient.subscribe(`orderbook:${symbol}`, (msg) => {
      if (!cancelled && msg.type === "snapshot") {
        applyOrderBookSnapshot(symbol, msg.data);
        tryMatchGuestRestingOrders(symbol);
      }
    });

    const unsubTrades = exchangeWsClient.subscribe(`trades:${symbol}`, (msg) => {
      if (!cancelled && msg.type === "trade") {
        const { gapDetected } = applyTrade(symbol, msg.data);
        if (gapDetected) {
          void fetchSnapshot();
        }
      }
    });

    const unsubTicker = exchangeWsClient.subscribe(`ticker:${symbol}`, (msg) => {
      if (!cancelled && msg.type === "ticker") {
        applyTicker(symbol, msg.data);
        tryMatchGuestRestingOrders(symbol);
      }
    });

    return () => {
      cancelled = true;
      unsubBook();
      unsubTrades();
      unsubTicker();
    };
  }, [
    symbol,
    resetForSymbol,
    fetchSnapshot,
    applyOrderBookSnapshot,
    applyTrade,
    applyTicker,
  ]);

  useEffect(() => {
    if (wsStatus === "connected") {
      return;
    }

    const timer = setInterval(() => {
      void fetchSnapshot();
    }, FALLBACK_POLL_INTERVAL_MS);

    return () => clearInterval(timer);
  }, [wsStatus, fetchSnapshot]);

  return {
    symbol,
    wsStatus,
    resync: fetchSnapshot,
  };
}

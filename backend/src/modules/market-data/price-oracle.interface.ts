import type { Prisma } from "@prisma/client";

export interface TickerQuote {
  externalSymbol: string;
  bestBid: Prisma.Decimal;
  bestAsk: Prisma.Decimal;
  bestBidQty: Prisma.Decimal;
  bestAskQty: Prisma.Decimal;
  midPrice: Prisma.Decimal;
  spread: Prisma.Decimal;
  spreadBps: Prisma.Decimal;
  exchangeUpdateId: number;
  receivedAt: number;
}

export interface Ticker24hStats {
  lastPrice: Prisma.Decimal;
  priceChange24h: Prisma.Decimal;
  priceChangePercent24h: Prisma.Decimal;
  high24h: Prisma.Decimal;
  low24h: Prisma.Decimal;
  volume24h: Prisma.Decimal;
  quoteVolume24h: Prisma.Decimal;
  statsUpdatedAt: number;
}

export interface TickerSnapshot extends TickerQuote {
  isStale: boolean;
  source: "BINANCE_ORACLE";
  lastPrice?: Prisma.Decimal | null;
  priceChange24h?: Prisma.Decimal | null;
  priceChangePercent24h?: Prisma.Decimal | null;
  high24h?: Prisma.Decimal | null;
  low24h?: Prisma.Decimal | null;
  volume24h?: Prisma.Decimal | null;
  quoteVolume24h?: Prisma.Decimal | null;
}

export interface MarketDataHealth {
  provider: "BINANCE_VISION";
  wsConnected: boolean;
  subscribedSymbols: string[];
  freshCount: number;
  staleCount: number;
  lastWsMessageAt: string | null;
  lastRestSyncAt: string | null;
  lastError: string | null;
}

export interface PriceOracle {
  start(): void;
  stop(): Promise<void>;
  getTicker(externalSymbol: string): TickerSnapshot | null;
}

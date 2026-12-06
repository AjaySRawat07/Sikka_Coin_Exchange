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

export interface TickerSnapshot extends TickerQuote {
  isStale: boolean;
  source: "BINANCE_ORACLE";
}

export interface PriceOracle {
  start(): void;
  stop(): Promise<void>;
  getTicker(externalSymbol: string): TickerSnapshot | null;
}

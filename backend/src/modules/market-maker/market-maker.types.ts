import type { OrderSide, Prisma } from "@prisma/client";

export interface MarketMakerLevelConfig {
  spreadPct: string;
  size: string;
}

export interface MarketMakerMarketConfig {
  marketSymbol: string;
  externalSymbol: string;
  levels: MarketMakerLevelConfig[];
  refreshTolerancePct: string;
  maxOrderAgeMs: number;
  targetBaseRatio: string;
  skewUpperRatio: string;
  skewLowerRatio: string;
}

export interface MarketMakerConfig {
  enabled: boolean;
  botEmail: string;
  refreshIntervalMs: number;
  markets: MarketMakerMarketConfig[];
}

export interface BotAssetBalances {
  baseAvailable: Prisma.Decimal;
  baseTotal: Prisma.Decimal;
  quoteAvailable: Prisma.Decimal;
  quoteTotal: Prisma.Decimal;
}

export interface QuoteIntent {
  side: OrderSide;
  levelIndex: number;
  price: Prisma.Decimal;
  quantity: Prisma.Decimal;
  estimatedLock: Prisma.Decimal;
}

export interface QuotePlan {
  bids: QuoteIntent[];
  asks: QuoteIntent[];
  baseRatio: Prisma.Decimal;
}

export interface MarketQuoteCursor {
  lastQuotedMid: Prisma.Decimal;
  quotedAtMs: number;
}

export interface BotStatus {
  enabled: boolean;
  running: boolean;
  isShuttingDown: boolean;
  cyclesCompleted: number;
  lastError: string | null;
}

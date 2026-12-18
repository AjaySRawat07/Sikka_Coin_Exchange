import type { AssetType, MarketStatus, Prisma, WalletScope } from "@prisma/client";

export type MarketFilterErrorCode =
  | "MARKET_NOT_TRADING"
  | "FILTER_FAILURE_PRICE"
  | "FILTER_FAILURE_LOT_SIZE"
  | "FILTER_FAILURE_NOTIONAL";

export interface MarketAssetSummary {
  id: string;
  symbol: string;
  name: string;
  type: AssetType;
  precision: number;
  isVirtual?: boolean;
  logoSymbol?: string | null;
}

export interface MarketFilterRules {
  symbol: string;
  status: MarketStatus;
  tickSize: Prisma.Decimal;
  stepSize: Prisma.Decimal;
  minQty: Prisma.Decimal;
  minNotional: Prisma.Decimal;
}

export interface MarketRecord extends MarketFilterRules {
  id: string;
  scope?: WalletScope;
  baseAssetId: string;
  quoteAssetId: string;
  makerFeeRate: Prisma.Decimal;
  takerFeeRate: Prisma.Decimal;
  externalSymbol: string | null;
  createdAt: Date;
  updatedAt: Date;
  baseAsset: MarketAssetSummary;
  quoteAsset: MarketAssetSummary;
}

export type OrderValidationResult =
  | { valid: true }
  | { valid: false; code: MarketFilterErrorCode; message: string };

export interface SerializedMarket {
  id: string;
  symbol: string;
  scope?: WalletScope;
  status: MarketStatus;
  baseAsset: MarketAssetSummary;
  quoteAsset: MarketAssetSummary;
  fees: {
    makerFeeRate: string;
    takerFeeRate: string;
  };
  filters: {
    priceFilter: {
      tickSize: string;
    };
    lotSize: {
      minQty: string;
      stepSize: string;
    };
    notional: {
      minNotional: string;
    };
  };
  externalSymbol: string | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface SerializedMarketTicker {
  symbol: string;
  externalSymbol: string;
  bestBid: string;
  bestAsk: string;
  midPrice: string;
  spread: string;
  spreadBps: string;
  lastPrice: string | null;
  priceChange24h: string | null;
  priceChangePercent24h: string | null;
  high24h: string | null;
  low24h: string | null;
  volume24h: string | null;
  quoteVolume24h: string | null;
  updatedAt: string;
  isStale: boolean;
  source: "BINANCE_ORACLE";
}

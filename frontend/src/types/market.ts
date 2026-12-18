import type { AssetType, WalletScope } from "./wallet";

export type MarketStatus = "TRADING" | "CANCEL_ONLY" | "HALTED";
export type CandleInterval = "1m" | "5m" | "15m" | "1h" | "4h" | "1d";

export interface MarketAssetSummary {
  id: string;
  symbol: string;
  name: string;
  type: AssetType;
  precision: number;
  isVirtual?: boolean;
  logoSymbol?: string | null;
}

export interface MarketDTO {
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
  createdAt: string;
  updatedAt: string;
}

export interface TickerDTO {
  symbol: string;
  externalSymbol: string;
  bestBid: string;
  bestAsk: string;
  midPrice: string;
  spread: string;
  spreadBps: string;
  lastPrice?: string | null;
  priceChange24h?: string | null;
  priceChangePercent24h?: string | null;
  high24h?: string | null;
  low24h?: string | null;
  volume24h?: string | null;
  quoteVolume24h?: string | null;
  updatedAt: string;
  isStale: boolean;
  source: "BINANCE_ORACLE";
}

export interface CandleBarDTO {
  time: number;
  open: string;
  high: string;
  low: string;
  close: string;
  volume: string;
}

export interface MarketKlinesResponseDTO {
  marketSymbol: string;
  externalSymbol: string;
  interval: CandleInterval;
  candles: CandleBarDTO[];
}

export interface MarketDataHealthDTO {
  provider: "BINANCE_VISION";
  wsConnected: boolean;
  subscribedSymbols: string[];
  freshCount: number;
  staleCount: number;
  lastWsMessageAt: string | null;
  lastRestSyncAt: string | null;
  lastError: string | null;
}

export type PriceLevelTuple = [price: string, totalQty: string];

export interface OrderBookDTO {
  symbol: string;
  bids: PriceLevelTuple[];
  asks: PriceLevelTuple[];
  lastSequence: string;
}

export interface PublicTradeDTO {
  id: string;
  marketSymbol: string;
  price: string;
  quantity: string;
  quoteAmount: string;
  takerSide: "BUY" | "SELL";
  sequence: string;
  createdAt: string;
}

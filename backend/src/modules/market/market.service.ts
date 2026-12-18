import { marketRepository } from "./market.repository.js";
import {
  binanceOracle,
  type CandleBar,
  type CandleInterval,
} from "../market-data/binance-oracle.client.js";
import type { MarketDataHealth, TickerSnapshot } from "../market-data/price-oracle.interface.js";
import { NotFoundError, ServiceUnavailableError } from "../../utils/errors.js";
import type { MarketRecord } from "./market.types.js";

export interface MarketWithTicker {
  market: MarketRecord;
  ticker: TickerSnapshot | null;
}

export interface MarketTickerView {
  marketSymbol: string;
  snapshot: TickerSnapshot;
}

export interface MarketKlinesView {
  marketSymbol: string;
  externalSymbol: string;
  interval: CandleInterval;
  candles: CandleBar[];
}

export class MarketService {
  async getMarkets(): Promise<MarketRecord[]> {
    return marketRepository.findAll();
  }

  async getMarketBySymbol(rawSymbol: string): Promise<MarketWithTicker> {
    const symbol = rawSymbol.trim().toUpperCase();
    const market = await marketRepository.findBySymbol(symbol);
    if (!market) {
      throw new NotFoundError(`Market '${symbol}' was not found`);
    }

    const ticker = market.externalSymbol ? binanceOracle.getTicker(market.externalSymbol) : null;
    return { market, ticker };
  }

  async getMarketTicker(rawSymbol: string): Promise<MarketTickerView> {
    const symbol = rawSymbol.trim().toUpperCase();
    const market = await marketRepository.findBySymbol(symbol);
    if (!market) {
      throw new NotFoundError(`Market '${symbol}' was not found`);
    }

    if (!market.externalSymbol) {
      throw new NotFoundError(`Market '${symbol}' does not have an external ticker stream`);
    }

    const snapshot = binanceOracle.getTicker(market.externalSymbol);
    if (!snapshot) {
      throw new ServiceUnavailableError(`Live ticker for '${symbol}' is not yet available`);
    }

    return {
      marketSymbol: market.symbol,
      snapshot,
    };
  }

  async getMarketKlines(
    rawSymbol: string,
    interval: CandleInterval = "1h",
    limit: number = 200,
  ): Promise<MarketKlinesView> {
    const symbol = rawSymbol.trim().toUpperCase();
    const market = await marketRepository.findBySymbol(symbol);
    if (!market) {
      throw new NotFoundError(`Market '${symbol}' was not found`);
    }

    if (!market.externalSymbol) {
      throw new NotFoundError(`Market '${symbol}' does not have an external historical feed`);
    }

    const candles = await binanceOracle.getCandles(market.externalSymbol, interval, limit);

    return {
      marketSymbol: market.symbol,
      externalSymbol: market.externalSymbol,
      interval,
      candles,
    };
  }

  getMarketDataHealth(): MarketDataHealth {
    return binanceOracle.getHealth();
  }
}

export const marketService = new MarketService();

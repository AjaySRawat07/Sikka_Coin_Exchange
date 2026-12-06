import type { Request, Response, NextFunction } from "express";
import { marketService } from "./market.service.js";
import { serializeTicker } from "./market.serializer.js";
import { marketSymbolParamSchema } from "./market.schema.js";
import type { MarketRecord, SerializedMarket } from "./market.types.js";

function serializeMarket(market: MarketRecord): SerializedMarket {
  return {
    id: market.id,
    symbol: market.symbol,
    status: market.status,
    baseAsset: market.baseAsset,
    quoteAsset: market.quoteAsset,
    fees: {
      makerFeeRate: market.makerFeeRate.toFixed(),
      takerFeeRate: market.takerFeeRate.toFixed(),
    },
    filters: {
      priceFilter: {
        tickSize: market.tickSize.toFixed(),
      },
      lotSize: {
        minQty: market.minQty.toFixed(),
        stepSize: market.stepSize.toFixed(),
      },
      notional: {
        minNotional: market.minNotional.toFixed(),
      },
    },
    externalSymbol: market.externalSymbol,
    createdAt: market.createdAt,
    updatedAt: market.updatedAt,
  };
}

export class MarketController {
  async getMarkets(_req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const markets = await marketService.getMarkets();

      res.status(200).json({
        success: true,
        data: {
          markets: markets.map(serializeMarket),
        },
      });
    } catch (error) {
      next(error);
    }
  }

  async getMarketBySymbol(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const parseResult = marketSymbolParamSchema.safeParse(req.params);
      if (!parseResult.success) {
        res.status(400).json({
          success: false,
          message: parseResult.error.issues[0]?.message ?? "Invalid market symbol",
        });
        return;
      }

      const { market, ticker } = await marketService.getMarketBySymbol(parseResult.data.symbol);

      res.status(200).json({
        success: true,
        data: {
          market: serializeMarket(market),
          ticker: ticker ? serializeTicker(market.symbol, ticker) : null,
        },
      });
    } catch (error) {
      next(error);
    }
  }

  async getMarketTicker(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const parseResult = marketSymbolParamSchema.safeParse(req.params);
      if (!parseResult.success) {
        res.status(400).json({
          success: false,
          message: parseResult.error.issues[0]?.message ?? "Invalid market symbol",
        });
        return;
      }

      const { marketSymbol, snapshot } = await marketService.getMarketTicker(
        parseResult.data.symbol,
      );

      res.status(200).json({
        success: true,
        data: {
          ticker: serializeTicker(marketSymbol, snapshot),
        },
      });
    } catch (error) {
      next(error);
    }
  }
}

export const marketController = new MarketController();

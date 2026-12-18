import type { Request, Response, NextFunction } from "express";
import { tradeService } from "./trade.service.js";
import { serializePublicTrade } from "./trade.serializer.js";
import { orderbookQuerySchema, tradesQuerySchema } from "./trade.schema.js";
import { marketSymbolParamSchema } from "../market/market.schema.js";
import { formatZodErrors } from "../../common/utils/validation.js";
import { UnauthorizedError } from "../../utils/errors.js";
import type { TradeRecord } from "./trade.types.js";

function serializeUserTrade(trade: TradeRecord, userId: string) {
  const isBuyer = trade.buyerId === userId;
  const orderId = isBuyer ? trade.buyOrderId : trade.sellOrderId;
  const fee = isBuyer ? trade.buyerFee : trade.sellerFee;

  return {
    id: trade.id,
    marketSymbol: trade.market.symbol,
    scope: trade.market.scope ?? (trade.market.symbol.endsWith("_VUSD") ? "DEMO" : "STANDARD"),
    orderId,
    side: isBuyer ? "BUY" : "SELL",
    role: orderId === trade.makerOrderId ? "MAKER" : "TAKER",
    price: trade.price.toFixed(),
    quantity: trade.quantity.toFixed(),
    quoteAmount: trade.quoteAmount.toFixed(),
    fee: fee.toFixed(),
    sequence: trade.sequence.toString(),
    createdAt: trade.createdAt,
  };
}

export class TradeController {
  async getOrderBook(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const symbolResult = marketSymbolParamSchema.safeParse(req.params);
      if (!symbolResult.success) {
        res.status(400).json({
          success: false,
          message: symbolResult.error.issues[0]?.message ?? "Invalid market symbol",
        });
        return;
      }

      const queryResult = orderbookQuerySchema.safeParse(req.query);
      if (!queryResult.success) {
        res.status(400).json({
          success: false,
          message: "Validation failed",
          errors: formatZodErrors(queryResult.error),
        });
        return;
      }

      const book = await tradeService.getOrderBook(
        symbolResult.data.symbol,
        queryResult.data.depth,
      );

      res.status(200).json({
        success: true,
        data: {
          symbol: book.symbol,
          bids: book.snapshot.bids,
          asks: book.snapshot.asks,
          lastSequence: book.snapshot.lastSequence,
        },
      });
    } catch (error) {
      next(error);
    }
  }

  async getMarketTrades(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const symbolResult = marketSymbolParamSchema.safeParse(req.params);
      if (!symbolResult.success) {
        res.status(400).json({
          success: false,
          message: symbolResult.error.issues[0]?.message ?? "Invalid market symbol",
        });
        return;
      }

      const queryResult = tradesQuerySchema.safeParse(req.query);
      if (!queryResult.success) {
        res.status(400).json({
          success: false,
          message: "Validation failed",
          errors: formatZodErrors(queryResult.error),
        });
        return;
      }

      const trades = await tradeService.getRecentMarketTrades(
        symbolResult.data.symbol,
        queryResult.data.limit,
      );

      res.status(200).json({
        success: true,
        data: {
          trades: trades.map(serializePublicTrade),
        },
      });
    } catch (error) {
      next(error);
    }
  }

  async getMyTrades(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      if (!req.auth) {
        throw new UnauthorizedError("Authentication required");
      }

      const queryResult = tradesQuerySchema.safeParse(req.query);
      if (!queryResult.success) {
        res.status(400).json({
          success: false,
          message: "Validation failed",
          errors: formatZodErrors(queryResult.error),
        });
        return;
      }

      const filter =
        queryResult.data.scope || queryResult.data.marketSymbol
          ? {
              ...(queryResult.data.scope ? { scope: queryResult.data.scope } : {}),
              ...(queryResult.data.marketSymbol
                ? { marketSymbol: queryResult.data.marketSymbol }
                : {}),
            }
          : undefined;
      const trades = filter
        ? await tradeService.getUserTrades(req.auth.userId, queryResult.data.limit, filter)
        : await tradeService.getUserTrades(req.auth.userId, queryResult.data.limit);

      res.status(200).json({
        success: true,
        data: {
          trades: trades.map((t) => serializeUserTrade(t, req.auth!.userId)),
        },
      });
    } catch (error) {
      next(error);
    }
  }
}

export const tradeController = new TradeController();

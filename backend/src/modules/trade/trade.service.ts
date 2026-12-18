import { Decimal } from "decimal.js";
import { bookRegistry } from "../matching/book-registry.js";
import type { BookOrder, OrderBookSnapshot } from "../matching/matching.types.js";
import { marketRepository } from "../market/market.repository.js";
import { orderRepository } from "../order/order.repository.js";
import { tradeRepository } from "./trade.repository.js";
import { NotFoundError } from "../../utils/errors.js";
import type { TradeRecord } from "./trade.types.js";

function toBookOrder(row: {
  id: string;
  userId: string;
  marketId: string;
  side: "BUY" | "SELL";
  price: { toFixed(): string };
  quantity: { toFixed(): string };
  filledQuantity: { toFixed(): string };
  sequence: bigint;
}): BookOrder {
  const qty = new Decimal(row.quantity.toFixed());
  const filled = new Decimal(row.filledQuantity.toFixed());

  return {
    id: row.id,
    userId: row.userId,
    marketId: row.marketId,
    side: row.side,
    price: new Decimal(row.price.toFixed()),
    quantity: qty,
    remainingQty: qty.minus(filled),
    sequence: row.sequence,
  };
}

export class TradeService {
  // Crash recovery: rebuild all in-memory order books deterministically from Postgres sequence order
  async hydrateBooks(): Promise<number> {
    bookRegistry.clearAll();
    const restingOrders = await orderRepository.findRestingOrders();

    for (const row of restingOrders) {
      const bookOrder = toBookOrder(row);
      if (bookOrder.remainingQty.gt(0)) {
        bookRegistry.getOrCreateBook(row.marketId).addRestingOrder(bookOrder);
      }
    }

    return restingOrders.length;
  }

  async rehydrateMarketBook(marketId: string): Promise<void> {
    const restingOrders = await orderRepository.findRestingOrders(marketId);
    const book = bookRegistry.getOrCreateBook(marketId);
    book.replaceAll(restingOrders.map(toBookOrder).filter((o) => o.remainingQty.gt(0)));
  }

  async getOrderBook(rawSymbol: string, depth: number = 20): Promise<{
    symbol: string;
    snapshot: OrderBookSnapshot;
  }> {
    const symbol = rawSymbol.trim().toUpperCase();
    const market = await marketRepository.findBySymbol(symbol);
    if (!market) {
      throw new NotFoundError(`Market '${symbol}' was not found`);
    }

    return {
      symbol: market.symbol,
      snapshot: bookRegistry.getSnapshot(market.id, depth),
    };
  }

  async getRecentMarketTrades(rawSymbol: string, limit: number = 50): Promise<TradeRecord[]> {
    const symbol = rawSymbol.trim().toUpperCase();
    const market = await marketRepository.findBySymbol(symbol);
    if (!market) {
      throw new NotFoundError(`Market '${symbol}' was not found`);
    }

    return tradeRepository.findMarketTrades(market.id, limit);
  }

  async getUserTrades(
    userId: string,
    limit: number = 50,
    filter?: { scope?: "STANDARD" | "DEMO"; marketSymbol?: string },
  ): Promise<TradeRecord[]> {
    return tradeRepository.findUserTrades(userId, limit, filter);
  }
}

export const tradeService = new TradeService();

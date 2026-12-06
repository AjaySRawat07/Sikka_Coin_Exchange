import { Decimal } from "decimal.js";
import type {
  BookOrder,
  MatchingSide,
  OrderBookSnapshot,
  PriceLevelTuple,
} from "./matching.types.js";

interface PriceLevel {
  priceKey: string;
  price: Decimal;
  orders: BookOrder[];
}

interface OrderLocation {
  side: MatchingSide;
  priceKey: string;
}

export class OrderBook {
  public readonly marketId: string;
  private bids: PriceLevel[] = [];
  private asks: PriceLevel[] = [];
  private readonly orderIndex = new Map<string, OrderLocation>();
  private lastSequence = 0n;

  constructor(marketId: string) {
    this.marketId = marketId;
  }

  bestBid(): BookOrder | undefined {
    return this.bids[0]?.orders[0];
  }

  bestAsk(): BookOrder | undefined {
    return this.asks[0]?.orders[0];
  }

  bestOpposite(incomingSide: MatchingSide): BookOrder | undefined {
    return incomingSide === "BUY" ? this.bestAsk() : this.bestBid();
  }

  hasOrder(orderId: string): boolean {
    return this.orderIndex.has(orderId);
  }

  recordSequence(sequence: bigint): void {
    if (sequence > this.lastSequence) {
      this.lastSequence = sequence;
    }
  }

  addRestingOrder(order: BookOrder): void {
    if (order.remainingQty.lte(0) || this.orderIndex.has(order.id)) {
      return;
    }

    const entry: BookOrder = { ...order };
    const priceKey = entry.price.toFixed();
    const levels = entry.side === "BUY" ? this.bids : this.asks;

    const level = this.getOrInsertLevel(levels, entry.side, entry.price, priceKey);
    this.insertBySequence(level.orders, entry);
    this.orderIndex.set(entry.id, { side: entry.side, priceKey });
    this.recordSequence(entry.sequence);
  }

  removeOrder(orderId: string): BookOrder | null {
    const loc = this.orderIndex.get(orderId);
    if (!loc) {
      return null;
    }

    this.orderIndex.delete(orderId);
    const levels = loc.side === "BUY" ? this.bids : this.asks;
    const levelIdx = levels.findIndex((lvl) => lvl.priceKey === loc.priceKey);
    if (levelIdx === -1) {
      return null;
    }

    const level = levels[levelIdx]!;
    const orderIdx = level.orders.findIndex((o) => o.id === orderId);
    if (orderIdx === -1) {
      return null;
    }

    const [removed] = level.orders.splice(orderIdx, 1);
    if (level.orders.length === 0) {
      levels.splice(levelIdx, 1);
    }

    return removed ?? null;
  }

  replaceAll(orders: BookOrder[]): void {
    this.clear();
    for (const order of orders) {
      this.addRestingOrder(order);
    }
  }

  clear(): void {
    this.bids = [];
    this.asks = [];
    this.orderIndex.clear();
    this.lastSequence = 0n;
  }

  getSnapshot(depth: number = 20): OrderBookSnapshot {
    const limit = Math.max(1, depth);
    return {
      marketId: this.marketId,
      bids: this.aggregateLevels(this.bids, limit),
      asks: this.aggregateLevels(this.asks, limit),
      lastSequence: this.lastSequence.toString(),
    };
  }

  private aggregateLevels(levels: PriceLevel[], limit: number): PriceLevelTuple[] {
    return levels.slice(0, limit).map((lvl) => {
      let totalQty = new Decimal(0);
      for (const order of lvl.orders) {
        totalQty = totalQty.plus(order.remainingQty);
      }
      return [lvl.priceKey, totalQty.toFixed()];
    });
  }

  private getOrInsertLevel(
    levels: PriceLevel[],
    side: MatchingSide,
    price: Decimal,
    priceKey: string,
  ): PriceLevel {
    let low = 0;
    let high = levels.length;

    while (low < high) {
      const mid = (low + high) >>> 1;
      const cmp = levels[mid]!.price.cmp(price);
      if (cmp === 0) {
        return levels[mid]!;
      }

      // Bids sort descending (highest first); asks sort ascending (lowest first)
      const comesBefore = side === "BUY" ? cmp > 0 : cmp < 0;
      if (comesBefore) {
        low = mid + 1;
      } else {
        high = mid;
      }
    }

    const created: PriceLevel = { priceKey, price, orders: [] };
    levels.splice(low, 0, created);
    return created;
  }

  private insertBySequence(queue: BookOrder[], order: BookOrder): void {
    if (queue.length === 0 || queue[queue.length - 1]!.sequence <= order.sequence) {
      queue.push(order);
      return;
    }

    const idx = queue.findIndex((existing) => existing.sequence > order.sequence);
    queue.splice(idx === -1 ? queue.length : idx, 0, order);
  }
}

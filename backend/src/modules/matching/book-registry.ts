import type { OrderBookSnapshot } from "./matching.types.js";
import { OrderBook } from "./order-book.js";

export class BookRegistry {
  private readonly books = new Map<string, OrderBook>();
  private readonly queues = new Map<string, Promise<unknown>>();

  getOrCreateBook(marketId: string): OrderBook {
    let book = this.books.get(marketId);
    if (!book) {
      book = new OrderBook(marketId);
      this.books.set(marketId, book);
    }
    return book;
  }

  getSnapshot(marketId: string, depth: number = 20): OrderBookSnapshot {
    return this.getOrCreateBook(marketId).getSnapshot(depth);
  }

  // Serializes match/cancel/settle per marketId so async DB awaits never interleave on the same book
  runSerialized<T>(marketId: string, task: (book: OrderBook) => Promise<T> | T): Promise<T> {
    const previous = this.queues.get(marketId) ?? Promise.resolve();
    const run = () => Promise.resolve(task(this.getOrCreateBook(marketId)));
    const next = previous.then(run, run);

    const cleanupTail = next.then(
      () => undefined,
      () => undefined,
    );
    this.queues.set(marketId, cleanupTail);

    return next;
  }

  clearAll(): void {
    this.books.clear();
    this.queues.clear();
  }
}

export const bookRegistry = new BookRegistry();

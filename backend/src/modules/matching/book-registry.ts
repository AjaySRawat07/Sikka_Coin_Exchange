import type { OrderBookSnapshot } from "./matching.types.js";
import { OrderBook } from "./order-book.js";

export type BookLatencyObserver = (marketId: string, durationMs: number) => void;

export class BookRegistry {
  private readonly books = new Map<string, OrderBook>();
  private readonly queues = new Map<string, Promise<unknown>>();
  private latencyObserver: BookLatencyObserver | null = null;

  setLatencyObserver(observer: BookLatencyObserver | null): void {
    this.latencyObserver = observer;
  }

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
    const run = async (): Promise<T> => {
      const startedAt = performance.now();
      try {
        return await task(this.getOrCreateBook(marketId));
      } finally {
        if (this.latencyObserver) {
          this.latencyObserver(marketId, performance.now() - startedAt);
        }
      }
    };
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

import { describe, it, expect } from "vitest";
import { Decimal } from "decimal.js";
import { OrderBook } from "../order-book.js";
import { matchingEngine } from "../matching-engine.js";
import type { BookOrder, MatchingSide } from "../matching.types.js";

let seqCounter = 1n;

function makeOrder(
  id: string,
  userId: string,
  side: MatchingSide,
  price: string,
  quantity: string,
  sequence?: bigint,
): BookOrder {
  const qty = new Decimal(quantity);
  return {
    id,
    userId,
    marketId: "mkt-btc-usdt",
    side,
    price: new Decimal(price),
    quantity: qty,
    remainingQty: qty,
    sequence: sequence ?? seqCounter++,
  };
}

describe("MatchingEngine & OrderBook (Pure TypeScript)", () => {
  it("executes full match at maker's price (price improvement) and clears the book", () => {
    const book = new OrderBook("mkt-btc-usdt");

    const makerSell = makeOrder("sell-1", "alice", "SELL", "60000", "0.1", 1n);
    expect(matchingEngine.match(book, makerSell)).toMatchObject({
      fills: [],
      restingOnBook: true,
      stpTriggered: false,
    });

    const takerBuy = makeOrder("buy-1", "bob", "BUY", "62000", "0.1", 2n);
    const result = matchingEngine.match(book, takerBuy);

    expect(result.fills).toHaveLength(1);
    expect(result.fills[0]!.price.toFixed()).toBe("60000");
    expect(result.fills[0]!.quantity.toFixed()).toBe("0.1");
    expect(result.fills[0]!.quoteAmount.toFixed()).toBe("6000");
    expect(result.remainingQty.isZero()).toBe(true);
    expect(result.restingOnBook).toBe(false);
    expect(book.getSnapshot()).toMatchObject({ bids: [], asks: [], lastSequence: "2" });
  });

  it("handles partial fills leaving taker remainder on book or maker remainder on book", () => {
    const book = new OrderBook("mkt-btc-usdt");
    matchingEngine.match(book, makeOrder("sell-1", "alice", "SELL", "50000", "0.4", 1n));

    // Larger incoming BUY consumes 0.4 and rests 0.6 on bids
    const bigBuy = matchingEngine.match(book, makeOrder("buy-1", "bob", "BUY", "50000", "1.0", 2n));
    expect(bigBuy.fills).toHaveLength(1);
    expect(bigBuy.remainingQty.toFixed()).toBe("0.6");
    expect(bigBuy.restingOnBook).toBe(true);
    expect(book.getSnapshot()).toMatchObject({
      bids: [["50000", "0.6"]],
      asks: [],
    });

    // Smaller incoming SELL consumes 0.25 leaving 0.35 on bob's resting bid
    const smallSell = matchingEngine.match(
      book,
      makeOrder("sell-2", "carol", "SELL", "49500", "0.25", 3n),
    );
    expect(smallSell.fills).toHaveLength(1);
    expect(smallSell.fills[0]!.price.toFixed()).toBe("50000");
    expect(smallSell.fills[0]!.makerFilled).toBe(false);
    expect(smallSell.fills[0]!.makerRemainingQtyAfter.toFixed()).toBe("0.35");
    expect(book.getSnapshot().bids).toEqual([["50000", "0.35"]]);
  });

  it("sweeps multiple price levels in strict price-time (FIFO sequence) priority", () => {
    const book = new OrderBook("mkt-btc-usdt");

    // Insert higher seq at 49500 before lower seq at 49500 to verify sequence tie-breaking
    matchingEngine.match(book, makeOrder("sell-hi", "u1", "SELL", "50000", "1", 10n));
    matchingEngine.match(book, makeOrder("sell-mid-late", "u2", "SELL", "49500", "1", 12n));
    matchingEngine.match(book, makeOrder("sell-mid-early", "u3", "SELL", "49500", "1", 11n));

    const sweep = matchingEngine.match(book, makeOrder("buy-sweep", "buyer", "BUY", "50000", "2.5", 13n));

    expect(sweep.fills.map((f) => [f.makerOrderId, f.price.toFixed(), f.quantity.toFixed()])).toEqual([
      ["sell-mid-early", "49500", "1"],
      ["sell-mid-late", "49500", "1"],
      ["sell-hi", "50000", "0.5"],
    ]);
    expect(sweep.remainingQty.toFixed()).toBe("0");
    expect(book.getSnapshot().asks).toEqual([["50000", "0.5"]]);
  });

  it("enforces Self-Trade Prevention (EXPIRE_TAKER) without touching resting self order", () => {
    const book = new OrderBook("mkt-btc-usdt");
    matchingEngine.match(book, makeOrder("sell-other", "bob", "SELL", "49000", "0.4", 1n));
    matchingEngine.match(book, makeOrder("sell-alice", "alice", "SELL", "50000", "1.0", 2n));

    const res = matchingEngine.match(book, makeOrder("buy-alice", "alice", "BUY", "51000", "1.0", 3n));

    expect(res.fills).toHaveLength(1);
    expect(res.fills[0]!.makerOrderId).toBe("sell-other");
    expect(res.stpTriggered).toBe(true);
    expect(res.remainingQty.toFixed()).toBe("0.6");
    expect(res.restingOnBook).toBe(false);
    expect(book.hasOrder("buy-alice")).toBe(false);
    expect(book.hasOrder("sell-alice")).toBe(true);
    expect(book.getSnapshot().asks).toEqual([["50000", "1"]]);
  });

  it("removes cancelled orders in O(1) and cleans empty price levels", () => {
    const book = new OrderBook("mkt-btc-usdt");
    matchingEngine.match(book, makeOrder("b1", "alice", "BUY", "48000", "1", 1n));
    matchingEngine.match(book, makeOrder("b2", "bob", "BUY", "49000", "2", 2n));

    expect(book.removeOrder("b2")?.id).toBe("b2");
    expect(book.removeOrder("b2")).toBeNull();
    expect(book.getSnapshot().bids).toEqual([["48000", "1"]]);
  });
});

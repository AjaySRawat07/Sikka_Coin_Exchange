import { Decimal } from "decimal.js";
import type { BookOrder, MatchFill, MatchResult } from "./matching.types.js";
import type { OrderBook } from "./order-book.js";

function pricesCross(incoming: BookOrder, resting: BookOrder): boolean {
  if (incoming.side === "BUY") {
    return incoming.price.gte(resting.price);
  }
  return incoming.price.lte(resting.price);
}

export class MatchingEngine {
  match(book: OrderBook, incoming: BookOrder): MatchResult {
    let remainingQty = incoming.remainingQty;
    const fills: MatchFill[] = [];
    let stpTriggered = false;

    while (remainingQty.gt(0)) {
      const resting = book.bestOpposite(incoming.side);
      if (!resting || !pricesCross(incoming, resting)) {
        break;
      }

      // EXPIRE_TAKER Self-Trade Prevention: stop matching and drop incoming remainder
      if (incoming.userId === resting.userId) {
        stpTriggered = true;
        break;
      }

      const fillQty = Decimal.min(remainingQty, resting.remainingQty);
      const fillPrice = resting.price; // Always execute at the resting maker's price
      const quoteAmount = fillPrice.mul(fillQty);

      remainingQty = remainingQty.minus(fillQty);
      resting.remainingQty = resting.remainingQty.minus(fillQty);
      const makerFilled = resting.remainingQty.isZero();

      const isBuyTaker = incoming.side === "BUY";
      fills.push({
        makerOrderId: resting.id,
        takerOrderId: incoming.id,
        buyOrderId: isBuyTaker ? incoming.id : resting.id,
        sellOrderId: isBuyTaker ? resting.id : incoming.id,
        buyerId: isBuyTaker ? incoming.userId : resting.userId,
        sellerId: isBuyTaker ? resting.userId : incoming.userId,
        makerUserId: resting.userId,
        takerUserId: incoming.userId,
        price: fillPrice,
        quantity: fillQty,
        quoteAmount,
        makerRemainingQtyAfter: resting.remainingQty,
        makerFilled,
      });

      if (makerFilled) {
        book.removeOrder(resting.id);
      }
    }

    let restingOnBook = false;
    if (!stpTriggered && remainingQty.gt(0)) {
      book.addRestingOrder({ ...incoming, remainingQty });
      restingOnBook = true;
    } else {
      book.recordSequence(incoming.sequence);
    }

    return {
      fills,
      remainingQty,
      restingOnBook,
      stpTriggered,
    };
  }
}

export const matchingEngine = new MatchingEngine();

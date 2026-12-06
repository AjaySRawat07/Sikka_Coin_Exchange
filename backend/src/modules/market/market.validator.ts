import { MarketStatus, Prisma } from "@prisma/client";
import type { MarketFilterRules, OrderValidationResult } from "./market.types.js";

export interface ValidateOrderInput {
  price: Prisma.Decimal;
  quantity: Prisma.Decimal;
}

// Pure Decimal validation (no DB calls, no IEEE-754 floats) reusable by both Market API and Order OMS.
export function validateOrderAgainstMarket(
  market: MarketFilterRules,
  input: ValidateOrderInput,
): OrderValidationResult {
  if (market.status !== MarketStatus.TRADING) {
    return {
      valid: false,
      code: "MARKET_NOT_TRADING",
      message: `Market '${market.symbol}' is currently ${market.status} and not accepting new orders`,
    };
  }

  const { price, quantity } = input;

  if (!price.isFinite() || price.lte(0) || !price.mod(market.tickSize).isZero()) {
    return {
      valid: false,
      code: "FILTER_FAILURE_PRICE",
      message: `Price must be positive and an exact multiple of tickSize (${market.tickSize.toFixed()})`,
    };
  }

  if (
    !quantity.isFinite() ||
    quantity.lt(market.minQty) ||
    !quantity.mod(market.stepSize).isZero()
  ) {
    return {
      valid: false,
      code: "FILTER_FAILURE_LOT_SIZE",
      message: `Quantity must be at least ${market.minQty.toFixed()} and a multiple of stepSize (${market.stepSize.toFixed()})`,
    };
  }

  const notional = price.mul(quantity);
  if (notional.lt(market.minNotional)) {
    return {
      valid: false,
      code: "FILTER_FAILURE_NOTIONAL",
      message: `Order value (price * quantity) must be at least ${market.minNotional.toFixed()}`,
    };
  }

  return { valid: true };
}

import { OrderSide, Prisma } from "@prisma/client";
import { validateOrderAgainstMarket } from "../market/market.validator.js";
import { computeRequiredLock } from "../order/order-lock.utils.js";
import type { OrderMarketConfig } from "../order/order.types.js";
import type {
  BotAssetBalances,
  MarketMakerMarketConfig,
  QuoteIntent,
  QuotePlan,
} from "./market-maker.types.js";

function snapToIncrement(
  value: Prisma.Decimal,
  increment: Prisma.Decimal,
  roundingMode: Prisma.Decimal.Rounding,
): Prisma.Decimal {
  return value.div(increment).toDecimalPlaces(0, roundingMode).mul(increment);
}

export function calculateLadderQuotes(
  midPrice: Prisma.Decimal,
  market: OrderMarketConfig,
  balances: BotAssetBalances,
  config: MarketMakerMarketConfig,
): QuotePlan {
  if (!midPrice.isFinite() || midPrice.lte(0)) {
    return { bids: [], asks: [], baseRatio: new Prisma.Decimal(0) };
  }

  const baseValue = balances.baseTotal.mul(midPrice);
  const totalPortfolioValue = baseValue.plus(balances.quoteTotal);
  const baseRatio = totalPortfolioValue.gt(0)
    ? baseValue.div(totalPortfolioValue)
    : new Prisma.Decimal("0.5");

  const pauseBids = baseRatio.gt(new Prisma.Decimal(config.skewUpperRatio));
  const pauseAsks = baseRatio.lt(new Prisma.Decimal(config.skewLowerRatio));

  const bids: QuoteIntent[] = [];
  const asks: QuoteIntent[] = [];
  let quoteBudget = balances.quoteAvailable;
  let baseBudget = balances.baseAvailable;

  for (let levelIndex = 0; levelIndex < config.levels.length; levelIndex++) {
    const level = config.levels[levelIndex]!;
    const spread = new Prisma.Decimal(level.spreadPct);
    const quantity = snapToIncrement(
      new Prisma.Decimal(level.size),
      market.stepSize,
      Prisma.Decimal.ROUND_FLOOR,
    );

    if (quantity.lte(0)) {
      continue;
    }

    // Directional tick rounding: Bids floor, Asks ceil so tight spreads never self-cross
    const bidPrice = snapToIncrement(
      midPrice.mul(new Prisma.Decimal(1).minus(spread)),
      market.tickSize,
      Prisma.Decimal.ROUND_FLOOR,
    );
    const askPrice = snapToIncrement(
      midPrice.mul(new Prisma.Decimal(1).plus(spread)),
      market.tickSize,
      Prisma.Decimal.ROUND_CEIL,
    );

    if (bidPrice.gte(askPrice)) {
      continue;
    }

    if (!pauseBids && validateOrderAgainstMarket(market, { price: bidPrice, quantity }).valid) {
      const { requiredLock } = computeRequiredLock(market, OrderSide.BUY, bidPrice, quantity);
      if (requiredLock.lte(quoteBudget)) {
        bids.push({
          side: OrderSide.BUY,
          levelIndex,
          price: bidPrice,
          quantity,
          estimatedLock: requiredLock,
        });
        quoteBudget = quoteBudget.minus(requiredLock);
      }
    }

    if (!pauseAsks && validateOrderAgainstMarket(market, { price: askPrice, quantity }).valid) {
      const { requiredLock } = computeRequiredLock(market, OrderSide.SELL, askPrice, quantity);
      if (requiredLock.lte(baseBudget)) {
        asks.push({
          side: OrderSide.SELL,
          levelIndex,
          price: askPrice,
          quantity,
          estimatedLock: requiredLock,
        });
        baseBudget = baseBudget.minus(requiredLock);
      }
    }
  }

  return { bids, asks, baseRatio };
}

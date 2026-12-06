import { OrderSide, Prisma } from "@prisma/client";
import type { OrderMarketConfig } from "./order.types.js";

export function computeRequiredLock(
  market: Pick<OrderMarketConfig, "baseAssetId" | "quoteAssetId" | "takerFeeRate" | "baseAsset" | "quoteAsset">,
  side: OrderSide,
  price: Prisma.Decimal,
  quantity: Prisma.Decimal,
): { lockedAssetId: string; lockedAssetSymbol: string; requiredLock: Prisma.Decimal } {
  if (side === OrderSide.BUY) {
    // Reserve quote value plus worst-case taker fee, rounded up to quote asset precision
    const grossQuote = price.mul(quantity).mul(new Prisma.Decimal(1).plus(market.takerFeeRate));
    return {
      lockedAssetId: market.quoteAssetId,
      lockedAssetSymbol: market.quoteAsset.symbol,
      requiredLock: grossQuote.toDecimalPlaces(
        market.quoteAsset.precision,
        Prisma.Decimal.ROUND_CEIL,
      ),
    };
  }

  return {
    lockedAssetId: market.baseAssetId,
    lockedAssetSymbol: market.baseAsset.symbol,
    requiredLock: quantity,
  };
}

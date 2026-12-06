import { describe, it, expect } from "vitest";
import { MarketStatus, Prisma } from "@prisma/client";
import { validateOrderAgainstMarket } from "../market.validator.js";

const btcUsdtRules = {
  symbol: "BTC_USDT",
  status: MarketStatus.TRADING,
  tickSize: new Prisma.Decimal("0.01"),
  stepSize: new Prisma.Decimal("0.0001"),
  minQty: new Prisma.Decimal("0.0001"),
  minNotional: new Prisma.Decimal("10"),
};

describe("validateOrderAgainstMarket", () => {
  it("accepts exact Decimal multiples passing tickSize, stepSize, minQty, and minNotional", () => {
    const result = validateOrderAgainstMarket(btcUsdtRules, {
      price: new Prisma.Decimal("100.05"),
      quantity: new Prisma.Decimal("0.1"),
    });

    expect(result).toEqual({ valid: true });
  });

  it("rejects CANCEL_ONLY and HALTED markets with MARKET_NOT_TRADING", () => {
    for (const status of [MarketStatus.CANCEL_ONLY, MarketStatus.HALTED]) {
      const result = validateOrderAgainstMarket(
        { ...btcUsdtRules, status },
        { price: new Prisma.Decimal("100.00"), quantity: new Prisma.Decimal("1") },
      );

      expect(result.valid).toBe(false);
      if (!result.valid) {
        expect(result.code).toBe("MARKET_NOT_TRADING");
      }
    }
  });

  it("rejects off-tick prices and non-positive prices with FILTER_FAILURE_PRICE", () => {
    const offTick = validateOrderAgainstMarket(btcUsdtRules, {
      price: new Prisma.Decimal("100.055"),
      quantity: new Prisma.Decimal("1"),
    });
    expect(offTick.valid).toBe(false);
    if (!offTick.valid) {
      expect(offTick.code).toBe("FILTER_FAILURE_PRICE");
    }

    const zeroPrice = validateOrderAgainstMarket(btcUsdtRules, {
      price: new Prisma.Decimal("0"),
      quantity: new Prisma.Decimal("1"),
    });
    expect(zeroPrice.valid).toBe(false);
    if (!zeroPrice.valid) {
      expect(zeroPrice.code).toBe("FILTER_FAILURE_PRICE");
    }
  });

  it("rejects classic IEEE-754 float trap 0.00015 against stepSize 0.0001 and below minQty", () => {
    const badStep = validateOrderAgainstMarket(btcUsdtRules, {
      price: new Prisma.Decimal("100000"),
      quantity: new Prisma.Decimal("0.00015"),
    });
    expect(badStep.valid).toBe(false);
    if (!badStep.valid) {
      expect(badStep.code).toBe("FILTER_FAILURE_LOT_SIZE");
    }

    const belowMinQty = validateOrderAgainstMarket(btcUsdtRules, {
      price: new Prisma.Decimal("100000"),
      quantity: new Prisma.Decimal("0.00005"),
    });
    expect(belowMinQty.valid).toBe(false);
    if (!belowMinQty.valid) {
      expect(belowMinQty.code).toBe("FILTER_FAILURE_LOT_SIZE");
    }
  });

  it("rejects orders whose notional (price * quantity) is under minNotional", () => {
    const result = validateOrderAgainstMarket(btcUsdtRules, {
      price: new Prisma.Decimal("10.00"),
      quantity: new Prisma.Decimal("0.9999"),
    });

    expect(result.valid).toBe(false);
    if (!result.valid) {
      expect(result.code).toBe("FILTER_FAILURE_NOTIONAL");
    }
  });
});

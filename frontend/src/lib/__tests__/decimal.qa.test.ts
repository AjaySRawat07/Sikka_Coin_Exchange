import { describe, it, expect } from "vitest";
import {
  computeOrderPreview,
  sanitizeDecimalInput,
  validateOrderInput,
} from "../decimal";
import type { MarketDTO } from "@/types/market";

const sampleMarket: MarketDTO = {
  id: "mkt-btc-vusd",
  symbol: "BTC_VUSD",
  scope: "DEMO",
  status: "TRADING",
  externalSymbol: "BTCUSDT",
  baseAsset: {
    id: "a-btc",
    symbol: "BTC",
    name: "Bitcoin",
    type: "CRYPTO",
    precision: 8,
    isVirtual: false,
    logoSymbol: "BTC",
  },
  quoteAsset: {
    id: "a-vusd",
    symbol: "VUSD",
    name: "Virtual USD",
    type: "FIAT",
    precision: 2,
    isVirtual: true,
    logoSymbol: "USD",
  },
  filters: {
    priceFilter: { tickSize: "0.01" },
    lotSize: { minQty: "0.0001", stepSize: "0.0001" },
    notional: { minNotional: "10" },
  },
  fees: {
    makerFeeRate: "0.001",
    takerFeeRate: "0.001",
  },
  createdAt: "2026-01-01T00:00:00.000Z",
  updatedAt: "2026-01-01T00:00:00.000Z",
};

describe("Frontend QA Decimal & Input Sanitization Edge Cases", () => {
  it("sanitizes commas, leading dots, duplicate dots, and non-numeric characters", () => {
    expect(sanitizeDecimalInput("65,123.45 ")).toBe("65123.45");
    expect(sanitizeDecimalInput(".5")).toBe("0.5");
    expect(sanitizeDecimalInput(".")).toBe("0.");
    expect(sanitizeDecimalInput("12.34.56")).toBe("12.3456");
    expect(sanitizeDecimalInput("-100abc")).toBe("100");
    expect(sanitizeDecimalInput("0." + "9".repeat(25))).toBe("0." + "9".repeat(18));
  });

  it("rejects scientific notation and malformed strings in validateOrderInput to match backend Zod", () => {
    expect(validateOrderInput(sampleMarket, "65000", "1e-4")).toBe(
      "Enter a valid positive decimal amount",
    );
    expect(validateOrderInput(sampleMarket, "6.5e4", "0.01")).toBe(
      "Enter a valid positive decimal price",
    );
    expect(validateOrderInput(sampleMarket, "65000.00", "0.0100")).toBeNull();
  });

  it("aligns BUY requiredLock ceiling rounding with backend computeRequiredLock", () => {
    // 65123.45 * 0.0015 = 97.685175 -> * 1.001 = 97.782860175 -> CEIL(2) = 97.79
    const preview = computeOrderPreview({
      side: "BUY",
      price: "65123.45",
      quantity: "0.0015",
      takerFeeRate: "0.001",
      quotePrecision: 2,
    });
    expect(preview.valid).toBe(true);
    expect(preview.requiredLock.toFixed(2)).toBe("97.79");
  });
});

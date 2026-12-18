import { describe, it, expect } from "vitest";
import {
  computeOrderPreview,
  computePercentageQuantity,
  floorToStep,
  validateOrderInput,
} from "../decimal";
import type { MarketDTO } from "@/types/market";

const sampleMarket: MarketDTO = {
  id: "mkt-sol-vusd",
  symbol: "SOL_VUSD",
  scope: "DEMO",
  status: "TRADING",
  baseAsset: { id: "a-sol", symbol: "SOL", name: "Solana", type: "CRYPTO", precision: 8 },
  quoteAsset: {
    id: "a-vusd",
    symbol: "VUSD",
    name: "Virtual USD (Demo)",
    type: "FIAT",
    precision: 2,
    isVirtual: true,
  },
  fees: { makerFeeRate: "0.001", takerFeeRate: "0.001" },
  filters: {
    priceFilter: { tickSize: "0.01" },
    lotSize: { minQty: "0.01", stepSize: "0.001" },
    notional: { minNotional: "5" },
  },
  externalSymbol: "SOLUSDT",
  createdAt: "2026-01-01T00:00:00.000Z",
  updatedAt: "2026-01-01T00:00:00.000Z",
};

describe("frontend decimal.js utilities", () => {
  it("computes exact BUY lock including taker fee and exact SELL base lock", () => {
    const buyPreview = computeOrderPreview({
      side: "BUY",
      price: "180.00",
      quantity: "2.000",
      takerFeeRate: "0.001",
    });

    expect(buyPreview.valid).toBe(true);
    expect(buyPreview.notional.toFixed(2)).toBe("360.00");
    expect(buyPreview.estimatedFee.toFixed(2)).toBe("0.36");
    expect(buyPreview.requiredLock.toFixed(2)).toBe("360.36");

    const sellPreview = computeOrderPreview({
      side: "SELL",
      price: "180.00",
      quantity: "2.000",
      takerFeeRate: "0.001",
    });
    expect(sellPreview.requiredLock.toFixed(3)).toBe("2.000");
  });

  it("floors 100% BUY quantity safely inside taker fee budget", () => {
    const maxQty = computePercentageQuantity({
      side: "BUY",
      percentage: 100,
      price: "200.00",
      availableBalance: "1000.00",
      market: sampleMarket,
    });
    // 1000 / (200 * 1.001) = 4.995004995 -> floored to stepSize 0.001 => 4.995
    expect(maxQty).toBe("4.995");
    expect(floorToStep("4.9959", "0.001").toFixed(3)).toBe("4.995");
  });

  it("enforces market tick, lot step, and min notional filters cleanly", () => {
    expect(validateOrderInput(sampleMarket, "180.005", "1.000")).toContain("tick size");
    expect(validateOrderInput(sampleMarket, "180.00", "1.0005")).toContain("step size");
    expect(validateOrderInput(sampleMarket, "10.00", "0.100")).toContain("at least 5 VUSD");
    expect(validateOrderInput(sampleMarket, "180.00", "1.000")).toBeNull();
  });
});

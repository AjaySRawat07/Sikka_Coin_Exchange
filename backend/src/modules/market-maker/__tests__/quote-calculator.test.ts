import { describe, it, expect } from "vitest";
import { MarketStatus, Prisma } from "@prisma/client";
import { calculateLadderQuotes } from "../quote-calculator.js";
import type { OrderMarketConfig } from "../../order/order.types.js";
import type { MarketMakerMarketConfig } from "../market-maker.types.js";

const btcMarket: OrderMarketConfig = {
  id: "mkt-btc",
  symbol: "BTC_USDT",
  baseAssetId: "asset-btc",
  quoteAssetId: "asset-usdt",
  status: MarketStatus.TRADING,
  tickSize: new Prisma.Decimal("0.01"),
  stepSize: new Prisma.Decimal("0.00001"),
  minQty: new Prisma.Decimal("0.0001"),
  minNotional: new Prisma.Decimal("10"),
  makerFeeRate: new Prisma.Decimal("0.001"),
  takerFeeRate: new Prisma.Decimal("0.001"),
  baseAsset: { id: "asset-btc", symbol: "BTC", name: "Bitcoin", precision: 8 },
  quoteAsset: { id: "asset-usdt", symbol: "USDT", name: "Tether USD", precision: 6 },
};

const botConfig: MarketMakerMarketConfig = {
  marketSymbol: "BTC_USDT",
  externalSymbol: "BTCUSDT",
  levels: [
    { spreadPct: "0.0005", size: "0.01000" },
    { spreadPct: "0.0015", size: "0.02000" },
    { spreadPct: "0.0030", size: "0.04000" },
  ],
  refreshTolerancePct: "0.0005",
  maxOrderAgeMs: 30_000,
  targetBaseRatio: "0.50",
  skewUpperRatio: "0.70",
  skewLowerRatio: "0.30",
};

describe("calculateLadderQuotes", () => {
  it("floors Bids and ceils Asks to tickSize so quotes never cross even on tight spreads", () => {
    const tightMarket: OrderMarketConfig = {
      ...btcMarket,
      tickSize: new Prisma.Decimal("1.00"),
    };
    const tightConfig: MarketMakerMarketConfig = {
      ...botConfig,
      levels: [{ spreadPct: "0.000005", size: "0.01000" }],
    };

    const plan = calculateLadderQuotes(
      new Prisma.Decimal("65000.517"),
      tightMarket,
      {
        baseAvailable: new Prisma.Decimal("5"),
        baseTotal: new Prisma.Decimal("5"),
        quoteAvailable: new Prisma.Decimal("325000"),
        quoteTotal: new Prisma.Decimal("325000"),
      },
      tightConfig,
    );

    expect(plan.bids).toHaveLength(1);
    expect(plan.asks).toHaveLength(1);
    // 65000.517 * 0.999995 = 65000.19 -> floor 65000; * 1.000005 = 65000.84 -> ceil 65001
    expect(plan.bids[0]!.price.toFixed()).toBe("65000");
    expect(plan.asks[0]!.price.toFixed()).toBe("65001");
    expect(plan.bids[0]!.price.lt(plan.asks[0]!.price)).toBe(true);
  });

  it("halts Bids when baseRatio > 0.70 and halts Asks when baseRatio < 0.30", () => {
    const mid = new Prisma.Decimal("60000");

    // Heavy BTC exposure: 8 BTC ($480k) vs $100k USDT -> baseRatio = 0.827 > 0.70
    const heavyBase = calculateLadderQuotes(
      mid,
      btcMarket,
      {
        baseAvailable: new Prisma.Decimal("8"),
        baseTotal: new Prisma.Decimal("8"),
        quoteAvailable: new Prisma.Decimal("100000"),
        quoteTotal: new Prisma.Decimal("100000"),
      },
      botConfig,
    );
    expect(heavyBase.baseRatio.gt("0.70")).toBe(true);
    expect(heavyBase.bids).toHaveLength(0);
    expect(heavyBase.asks).toHaveLength(3);

    // Heavy USDT exposure: 1 BTC ($60k) vs $500k USDT -> baseRatio = 0.107 < 0.30
    const heavyQuote = calculateLadderQuotes(
      mid,
      btcMarket,
      {
        baseAvailable: new Prisma.Decimal("1"),
        baseTotal: new Prisma.Decimal("1"),
        quoteAvailable: new Prisma.Decimal("500000"),
        quoteTotal: new Prisma.Decimal("500000"),
      },
      botConfig,
    );
    expect(heavyQuote.baseRatio.lt("0.30")).toBe(true);
    expect(heavyQuote.bids).toHaveLength(3);
    expect(heavyQuote.asks).toHaveLength(0);
  });

  it("drops deeper levels when available balance budget runs out and filters invalid minQty/minNotional", () => {
    const plan = calculateLadderQuotes(
      new Prisma.Decimal("60000"),
      btcMarket,
      {
        baseAvailable: new Prisma.Decimal("0.015"), // Covers level 0 (0.01), skips level 1 (0.02)
        baseTotal: new Prisma.Decimal("5"),
        quoteAvailable: new Prisma.Decimal("1000"), // Covers level 0 (~600.30), skips level 1 (~1200)
        quoteTotal: new Prisma.Decimal("300000"),
      },
      botConfig,
    );

    expect(plan.bids).toHaveLength(1);
    expect(plan.asks).toHaveLength(1);
    expect(plan.bids[0]!.quantity.toFixed()).toBe("0.01");
    expect(plan.asks[0]!.quantity.toFixed()).toBe("0.01");
  });
});

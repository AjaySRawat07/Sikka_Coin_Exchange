import { describe, it, expect } from "vitest";
import {
  calculateBehaviorProfile,
  type BehaviorFillInput,
} from "../behavior.calculator.js";

describe("calculateBehaviorProfile (Pure Decimal Spot Analytics)", () => {
  it("returns null ratios (never NaN) when zero fills exist", () => {
    const empty = calculateBehaviorProfile({ scope: "DEMO", trades: [] });
    expect(empty.totalFills).toBe(0);
    expect(empty.closedRoundTrips).toBe(0);
    expect(empty.hasEnoughData).toBe(false);
    expect(empty.feeDragPct).toBeNull();
    expect(empty.takerSharePct).toBeNull();
    expect(empty.winRatePct).toBeNull();
    expect(empty.avgWinQuote).toBeNull();
    expect(empty.avgLossQuote).toBeNull();
    expect(empty.postLossSizingRatio).toBeNull();
    expect(empty.lastTradeSequence).toBe("0");
  });

  it("computes average-cost basis partial fills, fee drag, maker/taker share, and post-loss sizing ratio", () => {
    const trades: BehaviorFillInput[] = [
      // Partial BUY 1: 1 BTC @ 100 (fee 0.1) + Partial BUY 2: 1 BTC @ 120 (fee 0.12) => 2 BTC cost = 220.22 (avg 110.11)
      {
        id: "t1",
        marketSymbol: "BTC_USDT",
        side: "BUY",
        role: "MAKER",
        price: "100",
        quantity: "1",
        quoteAmount: "100",
        userFee: "0.10",
        executedAt: "2026-01-01T00:00:00Z",
        sequence: "1",
      },
      {
        id: "t2",
        marketSymbol: "BTC_USDT",
        side: "BUY",
        role: "TAKER",
        price: "120",
        quantity: "1",
        quoteAmount: "120",
        userFee: "0.12",
        executedAt: "2026-01-01T00:01:00Z",
        sequence: "2",
      },
      // Close 1 BTC @ 130 (fee 0.13) -> net 129.87 vs avg cost 110.11 => WIN (+19.76)
      {
        id: "t3",
        marketSymbol: "BTC_USDT",
        side: "SELL",
        role: "TAKER",
        price: "130",
        quantity: "1",
        quoteAmount: "130",
        userFee: "0.13",
        executedAt: "2026-01-01T00:02:00Z",
        sequence: "3",
      },
      // Next order AFTER GAIN: Close remaining 1 BTC @ 100 (fee 0.10) -> size 100, net 99.90 vs cost 110.11 => LOSS (-10.21)
      {
        id: "t4",
        marketSymbol: "BTC_USDT",
        side: "SELL",
        role: "TAKER",
        price: "100",
        quantity: "1",
        quoteAmount: "100",
        userFee: "0.10",
        executedAt: "2026-01-01T00:03:00Z",
        sequence: "4",
      },
      // Next order AFTER LOSS: BUY 2 BTC @ 100 -> quoteAmount 200 (2.00x post-gain size of 100!)
      {
        id: "t5",
        marketSymbol: "BTC_USDT",
        side: "BUY",
        role: "MAKER",
        price: "100",
        quantity: "2",
        quoteAmount: "200",
        userFee: "0.20",
        executedAt: "2026-01-01T00:04:00Z",
        sequence: "5",
      },
    ];

    const profile = calculateBehaviorProfile({ scope: "STANDARD", trades });
    expect(profile.totalFills).toBe(5);
    expect(profile.closedRoundTrips).toBe(2);
    expect(profile.hasEnoughData).toBe(false);
    expect(profile.makerFills).toBe(2);
    expect(profile.takerFills).toBe(3);
    expect(profile.takerSharePct).toBe("60.0");
    expect(profile.winCount).toBe(1);
    expect(profile.lossCount).toBe(1);
    expect(profile.winRatePct).toBe("50.0");
    expect(profile.avgWinQuote).toBe("19.76");
    expect(profile.avgLossQuote).toBe("10.21");
    expect(profile.avgOrderSizeAfterGain).toBe("100.00");
    expect(profile.avgOrderSizeAfterLoss).toBe("200.00");
    expect(profile.postLossSizingRatio).toBe("2.00");
    expect(profile.feeDragPct).toBe("0.100");
    expect(profile.lastTradeSequence).toBe("5");
  });

  it("flips hasEnoughData to true only at >= 30 closed round-trips", () => {
    const trades: BehaviorFillInput[] = [];
    for (let i = 1; i <= 30; i += 1) {
      trades.push({
        id: `b-${i}`,
        marketSymbol: "ETH_VUSD",
        side: "BUY",
        role: "MAKER",
        price: "2000",
        quantity: "1",
        quoteAmount: "2000",
        userFee: "2",
        executedAt: "2026-01-01T00:00:00Z",
        sequence: String(i * 2 - 1),
      });
      trades.push({
        id: `s-${i}`,
        marketSymbol: "ETH_VUSD",
        side: "SELL",
        role: "TAKER",
        price: "2010",
        quantity: "1",
        quoteAmount: "2010",
        userFee: "2.01",
        executedAt: "2026-01-01T00:01:00Z",
        sequence: String(i * 2),
      });
    }

    const below = calculateBehaviorProfile({
      scope: "DEMO",
      trades: trades.slice(0, 58), // 29 round-trips
    });
    expect(below.closedRoundTrips).toBe(29);
    expect(below.hasEnoughData).toBe(false);

    const ready = calculateBehaviorProfile({ scope: "DEMO", trades });
    expect(ready.closedRoundTrips).toBe(30);
    expect(ready.hasEnoughData).toBe(true);
  });
});

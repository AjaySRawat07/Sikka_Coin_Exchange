import { describe, it, expect } from "vitest";
import { TickerStore } from "../ticker.store.js";

describe("TickerStore", () => {
  it("computes exact Decimal midPrice, spread, and spreadBps and tracks staleness", () => {
    const store = new TickerStore(15_000);

    const accepted = store.upsert(
      {
        symbol: "btcusdt",
        bestBid: "95000.10",
        bestBidQty: "1.25",
        bestAsk: "95000.30",
        bestAskQty: "0.75",
        exchangeUpdateId: 100,
      },
      1_000_000,
    );

    expect(accepted).toBe(true);

    const fresh = store.get("BTCUSDT", 1_015_000);
    expect(fresh).not.toBeNull();
    expect(fresh?.midPrice.toFixed()).toBe("95000.2");
    expect(fresh?.spread.toFixed()).toBe("0.2");
    expect(fresh?.spreadBps.toFixed()).toBe("0.02");
    expect(fresh?.isStale).toBe(false);
    expect(fresh?.source).toBe("BINANCE_ORACLE");

    const stale = store.get("BTCUSDT", 1_015_001);
    expect(stale?.isStale).toBe(true);
  });

  it("drops out-of-order updates (u <= stored u) and prevents cold-start u=0 from overwriting WS ticks", () => {
    const store = new TickerStore(15_000);

    expect(
      store.upsert(
        {
          symbol: "ETHUSDT",
          bestBid: "3000.00",
          bestBidQty: "2",
          bestAsk: "3001.00",
          bestAskQty: "3",
          exchangeUpdateId: 500,
        },
        10_000,
      ),
    ).toBe(true);

    // Older WS packet or slower REST bootstrap (u = 0) must be ignored
    expect(
      store.upsert(
        {
          symbol: "ETHUSDT",
          bestBid: "2900.00",
          bestBidQty: "1",
          bestAsk: "2901.00",
          bestAskQty: "1",
          exchangeUpdateId: 500,
        },
        10_100,
      ),
    ).toBe(false);
    expect(
      store.upsert(
        {
          symbol: "ETHUSDT",
          bestBid: "2800.00",
          bestBidQty: "1",
          bestAsk: "2801.00",
          bestAskQty: "1",
          exchangeUpdateId: 0,
        },
        10_200,
      ),
    ).toBe(false);

    expect(store.get("ETHUSDT", 10_200)?.bestBid.toFixed()).toBe("3000");
  });

  it("rejects crossed quotes or non-positive prices", () => {
    const store = new TickerStore(15_000);

    expect(
      store.upsert({
        symbol: "BTCUSDT",
        bestBid: "95000",
        bestBidQty: "1",
        bestAsk: "94999",
        bestAskQty: "1",
        exchangeUpdateId: 1,
      }),
    ).toBe(false);

    expect(
      store.upsert({
        symbol: "BTCUSDT",
        bestBid: "0",
        bestBidQty: "1",
        bestAsk: "95000",
        bestAskQty: "1",
        exchangeUpdateId: 2,
      }),
    ).toBe(false);
  });
});

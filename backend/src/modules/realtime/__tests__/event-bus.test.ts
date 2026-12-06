import { describe, it, expect, vi, afterEach } from "vitest";
import { RealtimeEventBus } from "../event-bus.js";

describe("RealtimeEventBus", () => {
  const bus = new RealtimeEventBus();

  afterEach(() => {
    bus.removeAllListeners();
    vi.restoreAllMocks();
  });

  it("publishes typed events to subscribers and stops delivery after unsubscribe", () => {
    const received: string[] = [];
    const unsubscribe = bus.subscribe("orderbook:changed", (event) => {
      received.push(`${event.marketSymbol}:${event.snapshot.lastSequence}`);
    });

    const snapshot = {
      marketId: "mkt-1",
      bids: [["95000", "0.5"]] as [string, string][],
      asks: [] as [string, string][],
      lastSequence: "7",
    };

    bus.publish("orderbook:changed", { marketSymbol: "BTC_USDT", snapshot });
    unsubscribe();
    bus.publish("orderbook:changed", {
      marketSymbol: "BTC_USDT",
      snapshot: { ...snapshot, lastSequence: "8" },
    });

    expect(received).toEqual(["BTC_USDT:7"]);
  });

  it("isolates throwing listeners so remaining subscribers still receive events", () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => { });
    const healthy = vi.fn();

    bus.subscribe("trade:executed", () => {
      throw new Error("socket write failed");
    });
    bus.subscribe("trade:executed", healthy);

    const tradePayload = {
      marketSymbol: "BTC_USDT",
      trade: {
        id: "tr-1",
        marketSymbol: "BTC_USDT",
        price: "95000",
        quantity: "0.01",
        quoteAmount: "950",
        takerSide: "BUY" as const,
        sequence: "1",
        createdAt: "2026-12-07T00:00:00.000Z",
      },
    };

    expect(() => bus.publish("trade:executed", tradePayload)).not.toThrow();
    expect(healthy).toHaveBeenCalledWith(tradePayload);
    expect(errorSpy).toHaveBeenCalledTimes(1);
  });
});

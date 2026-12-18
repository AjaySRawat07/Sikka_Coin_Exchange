import { describe, it, expect, beforeEach } from "vitest";
import { useGuestSandboxStore } from "../guest-sandbox-store";
import type { MarketDTO } from "@/types/market";

const btcVusdMarket: MarketDTO = {
  id: "mkt-btc-vusd",
  symbol: "BTC_VUSD",
  scope: "DEMO",
  status: "TRADING",
  externalSymbol: "BTCUSDT",
  baseAsset: {
    id: "asset-btc",
    symbol: "BTC",
    name: "Bitcoin",
    type: "CRYPTO",
    precision: 8,
    isVirtual: false,
    logoSymbol: "BTC",
  },
  quoteAsset: {
    id: "asset-vusd",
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

describe("useGuestSandboxStore ($100,000 VUSD dummy sandbox)", () => {
  beforeEach(() => {
    window.localStorage.clear();
    useGuestSandboxStore.getState().resetToDefault();
  });

  it("initializes $100,000.00 VUSD and executes crossing BUY at bestAsk with price-improvement refund", () => {
    const initial = useGuestSandboxStore.getState();
    expect(initial.balances.VUSD).toEqual({
      available: "100000.00",
      locked: "0.00",
    });

    // Limit BUY 0.1 BTC @ 62,000 when bestAsk is 60,000 -> executes at 60,000 (fee = 6.00)
    const order = initial.placeOrder({
      market: btcVusdMarket,
      side: "BUY",
      price: "62000.00",
      quantity: "0.1000",
      bestBid: "59990.00",
      bestAsk: "60000.00",
    });

    expect(order.status).toBe("FILLED");
    const after = useGuestSandboxStore.getState();
    expect(after.balances.BTC?.available).toBe("0.1");
    expect(after.balances.VUSD?.locked).toBe("0.00");
    // 100000.00 - (6000.00 + 6.00) = 93994.00
    expect(after.balances.VUSD?.available).toBe("93994.00");
    expect(after.trades[0]?.price).toBe("60000.00");
  });

  it("locks funds on resting order, cancels cleanly, and wipes completely on account connection", () => {
    const resting = useGuestSandboxStore.getState().placeOrder({
      market: btcVusdMarket,
      side: "BUY",
      price: "50000.00",
      quantity: "0.1000",
      bestBid: "59990.00",
      bestAsk: "60000.00",
    });

    expect(resting.status).toBe("OPEN");
    // Required lock = 50000 * 0.1 * 1.001 = 5005.00
    expect(useGuestSandboxStore.getState().balances.VUSD).toEqual({
      available: "94995.00",
      locked: "5005.00",
    });

    useGuestSandboxStore.getState().cancelOrder(resting.id);
    expect(useGuestSandboxStore.getState().balances.VUSD).toEqual({
      available: "100000.00",
      locked: "0.00",
    });

    // Place another order, then simulate account connection wipe
    useGuestSandboxStore.getState().placeOrder({
      market: btcVusdMarket,
      side: "BUY",
      price: "60000.00",
      quantity: "0.0500",
      bestAsk: "60000.00",
    });
    expect(useGuestSandboxStore.getState().orders.length).toBe(2);

    useGuestSandboxStore.getState().clearOnConnect();
    const wiped = useGuestSandboxStore.getState();
    expect(wiped.orders).toHaveLength(0);
    expect(wiped.trades).toHaveLength(0);
    expect(wiped.balances.VUSD?.available).toBe("100000.00");
    expect(window.localStorage.getItem("sikka_guest_sandbox_v1")).toBeNull();
  });
});

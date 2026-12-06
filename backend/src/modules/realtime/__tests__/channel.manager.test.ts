import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import WebSocket from "ws";
import { ChannelManager, parseRealtimeChannel, type SocketLike } from "../channel.manager.js";

function makeSocket(readyState: number = WebSocket.OPEN): SocketLike & { sent: string[]; send: ReturnType<typeof vi.fn> } {
  const sent: string[] = [];
  return {
    readyState,
    sent,
    send: vi.fn((data: string) => {
      sent.push(data);
    }),
  };
}

describe("ChannelManager", () => {
  let manager: ChannelManager;

  beforeEach(() => {
    manager = new ChannelManager(["BTC_USDT", "ETH_USDT"]);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("validates channel prefixes and market symbols cleanly", () => {
    expect(parseRealtimeChannel("orderbook:btc_usdt")).toEqual({
      channel: "orderbook:BTC_USDT",
      prefix: "orderbook",
      symbol: "BTC_USDT",
    });
    expect(parseRealtimeChannel("my-orders:BTC_USDT")).toBeNull();
    expect(parseRealtimeChannel("orderbook:BTC:USDT")).toBeNull();
    expect(parseRealtimeChannel("orderbook:")).toBeNull();

    const ws = makeSocket();
    expect(manager.subscribe(ws, "my-orders:BTC_USDT")).toMatchObject({
      ok: false,
      code: "INVALID_CHANNEL",
    });
    expect(manager.subscribe(ws, "orderbook:DOGE_USDT")).toMatchObject({
      ok: false,
      code: "UNKNOWN_MARKET",
    });
    expect(manager.getClientCount()).toBe(0);
    expect(manager.getActiveChannelCount()).toBe(0);
  });

  it("subscribes idempotently, unsubscribes cleanly, and deletes empty channel sets", () => {
    const ws = makeSocket();

    expect(manager.subscribe(ws, "orderbook:btc_usdt")).toEqual({
      ok: true,
      channel: "orderbook:BTC_USDT",
      prefix: "orderbook",
      symbol: "BTC_USDT",
    });
    // Duplicate subscribe does not duplicate entries
    manager.subscribe(ws, "orderbook:BTC_USDT");
    manager.subscribe(ws, "trades:BTC_USDT");

    expect(manager.getSubscriberCount("orderbook:BTC_USDT")).toBe(1);
    expect(manager.getClientChannels(ws)).toEqual(["orderbook:BTC_USDT", "trades:BTC_USDT"]);
    expect(manager.getActiveChannelCount()).toBe(2);

    expect(manager.unsubscribe(ws, "orderbook:BTC_USDT")).toEqual({
      ok: true,
      channel: "orderbook:BTC_USDT",
      removed: true,
    });
    expect(manager.getSubscriberCount("orderbook:BTC_USDT")).toBe(0);
    expect(manager.getActiveChannelCount()).toBe(1);

    manager.removeClient(ws);
    expect(manager.getClientCount()).toBe(0);
    expect(manager.getActiveChannelCount()).toBe(0);
  });

  it("broadcasts JSON once to OPEN sockets and skips closed/failing sockets safely", () => {
    vi.spyOn(console, "warn").mockImplementation(() => { });
    const openWs1 = makeSocket(WebSocket.OPEN);
    const openWs2 = makeSocket(WebSocket.OPEN);
    const closedWs = makeSocket(WebSocket.CLOSED);
    const failingWs = makeSocket(WebSocket.OPEN);
    failingWs.send.mockImplementation(() => {
      throw new Error("broken pipe");
    });

    manager.subscribe(openWs1, "trades:BTC_USDT");
    manager.subscribe(openWs2, "trades:BTC_USDT");
    manager.subscribe(closedWs, "trades:BTC_USDT");
    manager.subscribe(failingWs, "trades:BTC_USDT");

    const stringifySpy = vi.spyOn(JSON, "stringify");
    const payload = { op: "pong" } as const;

    // Zero subscribers on idle channel skips JSON.stringify entirely
    expect(manager.broadcast("trades:ETH_USDT", payload)).toBe(0);
    expect(stringifySpy).not.toHaveBeenCalled();

    const sentCount = manager.broadcast("trades:BTC_USDT", payload);
    expect(sentCount).toBe(2);
    expect(stringifySpy).toHaveBeenCalledTimes(1);
    expect(closedWs.send).not.toHaveBeenCalled();
    expect(openWs1.sent).toEqual(['{"op":"pong"}']);
    expect(openWs2.sent).toEqual(['{"op":"pong"}']);
  });
});

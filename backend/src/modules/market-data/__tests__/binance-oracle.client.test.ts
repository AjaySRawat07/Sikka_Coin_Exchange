import { EventEmitter } from "node:events";
import { describe, it, expect, vi, afterEach } from "vitest";
import WebSocket from "ws";
import { BinanceOracleClient, parseBinanceStreamPayload } from "../binance-oracle.client.js";
import { eventBus } from "../../realtime/event-bus.js";

class FakeSocket extends EventEmitter {
  public readyState: number = WebSocket.OPEN;
  public terminate = vi.fn(() => {
    this.readyState = WebSocket.CLOSED;
    this.emit("close");
  });
}

describe("BinanceOracleClient", () => {
  afterEach(() => {
    eventBus.removeAllListeners();
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("parses combined stream payloads and ignores control/malformed frames safely", () => {
    const combined = JSON.stringify({
      stream: "btcusdt@bookTicker",
      data: { u: 42, s: "BTCUSDT", b: "95000.00", B: "1.5", a: "95001.00", A: "2.0" },
    });

    expect(parseBinanceStreamPayload(combined)).toEqual({
      symbol: "BTCUSDT",
      bestBid: "95000.00",
      bestBidQty: "1.5",
      bestAsk: "95001.00",
      bestAskQty: "2.0",
      exchangeUpdateId: 42,
    });

    expect(parseBinanceStreamPayload('{"event":"serverShutdown"}')).toBeNull();
    expect(parseBinanceStreamPayload("not-json")).toBeNull();
  });

  it("boots cleanly without throwing even when Binance REST & WS fail", async () => {
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => { });
    const fakeSocket = new FakeSocket();

    const client = new BinanceOracleClient({
      fetchFn: vi.fn().mockRejectedValue(new Error("ENOTFOUND data-api.binance.vision")),
      createSocket: () => fakeSocket as unknown as WebSocket,
    });

    client.start();
    await client.bootstrapRestSnapshot();

    expect(client.getTicker("BTCUSDT")).toBeNull();
    expect(warnSpy).toHaveBeenCalled();

    await client.stop();
  });

  it("terminates silent socket on watchdog timeout and reconnects with backoff", async () => {
    vi.useFakeTimers();
    vi.spyOn(console, "warn").mockImplementation(() => { });
    const sockets: FakeSocket[] = [];

    const client = new BinanceOracleClient({
      watchdogSilenceMs: 45_000,
      watchdogIntervalMs: 15_000,
      fetchFn: vi.fn().mockResolvedValue({ ok: false, status: 503 } as Response),
      createSocket: () => {
        const s = new FakeSocket();
        sockets.push(s);
        return s as unknown as WebSocket;
      },
    });

    client.start();
    expect(sockets).toHaveLength(1);

    // Emit one valid message, then stay silent beyond 45s
    sockets[0]!.emit(
      "message",
      Buffer.from(
        JSON.stringify({
          stream: "btcusdt@bookTicker",
          data: { u: 10, s: "BTCUSDT", b: "95000.00", B: "1", a: "95001.00", A: "1" },
        }),
      ),
    );
    expect(client.getTicker("BTCUSDT")?.isStale).toBe(false);

    // Advance 60s (past 45s silence threshold + next 15s watchdog tick) -> terminates socket[0]
    await vi.advanceTimersByTimeAsync(60_000);
    expect(sockets[0]!.terminate).toHaveBeenCalledTimes(1);

    // Advance past max 1.5s first backoff+jitter -> second socket opens
    await vi.advanceTimersByTimeAsync(2_000);
    expect(sockets).toHaveLength(2);

    await client.stop();
  });

  it("publishes ticker:updated throttled independently per symbol", async () => {
    const emitted: Array<{ symbol: string; midPrice: string }> = [];
    eventBus.subscribe("ticker:updated", (evt) => {
      emitted.push({
        symbol: evt.externalSymbol,
        midPrice: evt.snapshot.midPrice.toFixed(),
      });
    });

    const client = new BinanceOracleClient({
      tickerEmitIntervalMs: 500,
    });

    const frame = (u: number, s: string, b: string, a: string) =>
      JSON.stringify({ stream: `${s.toLowerCase()}@bookTicker`, data: { u, s, b, B: "1", a, A: "1" } });

    expect(client.ingestRawPayload(frame(1, "BTCUSDT", "95000", "95002"), 1_000)).toBe(true);
    // Within 500ms window on BTCUSDT -> store updates, event throttled
    expect(client.ingestRawPayload(frame(2, "BTCUSDT", "95010", "95012"), 1_200)).toBe(true);
    // Different symbol within BTC's cooldown -> emits immediately without starvation
    expect(client.ingestRawPayload(frame(1, "ETHUSDT", "3500", "3502"), 1_250)).toBe(true);
    // Out-of-order BTCUSDT after 500ms -> rejected, no emit
    expect(client.ingestRawPayload(frame(1, "BTCUSDT", "94000", "94002"), 1_600)).toBe(false);
    // Valid BTCUSDT after 500ms cooldown -> emits latest midPrice
    expect(client.ingestRawPayload(frame(3, "BTCUSDT", "95020", "95022"), 1_600)).toBe(true);

    expect(emitted).toEqual([
      { symbol: "BTCUSDT", midPrice: "95001" },
      { symbol: "ETHUSDT", midPrice: "3501" },
      { symbol: "BTCUSDT", midPrice: "95021" },
    ]);

    await client.stop();
  });
});

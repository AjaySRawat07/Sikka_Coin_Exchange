import { EventEmitter } from "node:events";
import { describe, it, expect, vi, afterEach } from "vitest";
import WebSocket from "ws";
import {
  BinanceOracleClient,
  parseBinance24hPayload,
  parseBinanceStreamPayload,
} from "../binance-oracle.client.js";
import { ServiceUnavailableError } from "../../../utils/errors.js";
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

  it("parses @ticker 24h payloads, caches klines from Binance without fabricating on failure, and reports health", async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce({
      ok: true,
      json: async () => [
        [1700000000000, "94000.00", "95500.00", "93800.00", "95100.00", "123.45", 1700003599999],
      ],
    });

    const statsRaw = JSON.stringify({
      stream: "solusdt@ticker",
      data: {
        e: "24hrTicker",
        s: "SOLUSDT",
        c: "185.50",
        p: "5.50",
        P: "3.06",
        h: "188.00",
        l: "178.00",
        v: "150000",
        q: "27500000",
      },
    });
    expect(parseBinance24hPayload(statsRaw)).toMatchObject({
      symbol: "SOLUSDT",
      priceChangePercent: "3.06",
    });

    const client = new BinanceOracleClient({
      symbols: ["solusdt"],
      fetchFn: fetchMock,
    });

    client.ingestRawPayload(
      JSON.stringify({
        stream: "solusdt@bookTicker",
        data: { u: 5, s: "SOLUSDT", b: "185.40", B: "10", a: "185.60", A: "12" },
      }),
      50_000,
    );
    client.ingestRawPayload(statsRaw, 50_100);

    const snap = client.getTicker("SOLUSDT");
    expect(snap?.midPrice.toFixed()).toBe("185.5");
    expect(snap?.priceChangePercent24h?.toFixed()).toBe("3.06");
    expect(snap?.high24h?.toFixed()).toBe("188");

    const bars1 = await client.getCandles("SOLUSDT", "1h", 100, 50_200);
    const bars2 = await client.getCandles("SOLUSDT", "1h", 100, 55_000);
    expect(bars1).toEqual([
      {
        time: 1700000000,
        open: "94000.00",
        high: "95500.00",
        low: "93800.00",
        close: "95100.00",
        volume: "123.45",
      },
    ]);
    expect(bars2).toEqual(bars1);
    expect(fetchMock).toHaveBeenCalledTimes(1);

    // Cache expired or different interval failing must throw ServiceUnavailableError rather than fabricating
    fetchMock.mockResolvedValueOnce({ ok: false, status: 429 });
    await expect(client.getCandles("SOLUSDT", "5m", 100, 60_000)).rejects.toThrow(
      ServiceUnavailableError,
    );

    const health = client.getHealth();
    expect(health.provider).toBe("BINANCE_VISION");
    expect(health.subscribedSymbols).toEqual(["SOLUSDT"]);
  });
});

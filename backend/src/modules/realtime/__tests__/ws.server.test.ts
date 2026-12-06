import http from "node:http";
import type { AddressInfo } from "node:net";
import { Prisma } from "@prisma/client";
import { describe, it, expect, afterEach } from "vitest";
import WebSocket from "ws";
import { ChannelManager } from "../channel.manager.js";
import { RealtimeEventBus } from "../event-bus.js";
import { RealtimeWsServer } from "../ws.server.js";

function nextJsonMessage(ws: WebSocket): Promise<Record<string, unknown>> {
  return new Promise((resolve, reject) => {
    const onMessage = (raw: WebSocket.RawData) => {
      cleanup();
      resolve(JSON.parse(raw.toString()) as Record<string, unknown>);
    };
    const onError = (err: Error) => {
      cleanup();
      reject(err);
    };
    const cleanup = () => {
      ws.off("message", onMessage);
      ws.off("error", onError);
    };
    ws.on("message", onMessage);
    ws.on("error", onError);
  });
}

function waitForOpen(ws: WebSocket): Promise<void> {
  if (ws.readyState === WebSocket.OPEN) {
    return Promise.resolve();
  }
  return new Promise((resolve, reject) => {
    ws.once("open", () => resolve());
    ws.once("error", reject);
  });
}

describe("RealtimeWsServer", () => {
  let httpServer: http.Server | null = null;
  let wsServer: RealtimeWsServer | null = null;
  const openSockets: WebSocket[] = [];

  afterEach(async () => {
    for (const socket of openSockets) {
      if (socket.readyState === WebSocket.OPEN || socket.readyState === WebSocket.CONNECTING) {
        socket.terminate();
      }
    }
    openSockets.length = 0;

    if (wsServer) {
      await wsServer.close();
      wsServer = null;
    }
    if (httpServer) {
      await new Promise<void>((resolve) => httpServer!.close(() => resolve()));
      httpServer = null;
    }
  });

  async function startHarness(options?: { autoPong?: boolean }) {
    const bus = new RealtimeEventBus();
    const channels = new ChannelManager();
    httpServer = http.createServer();

    wsServer = new RealtimeWsServer({
      eventBus: bus,
      channelManager: channels,
      heartbeatIntervalMs: 0,
      loadMarkets: async () => [
        { id: "mkt-btc", symbol: "BTC_USDT", externalSymbol: "BTCUSDT" },
      ],
      getSnapshot: () => ({
        marketId: "mkt-btc",
        bids: [["95000", "0.5"]],
        asks: [["95100", "0.25"]],
        lastSequence: "42",
      }),
      getTicker: () => ({
        externalSymbol: "BTCUSDT",
        bestBid: new Prisma.Decimal("95000"),
        bestAsk: new Prisma.Decimal("95010"),
        bestBidQty: new Prisma.Decimal("1"),
        bestAskQty: new Prisma.Decimal("1"),
        midPrice: new Prisma.Decimal("95005"),
        spread: new Prisma.Decimal("10"),
        spreadBps: new Prisma.Decimal("1.05"),
        exchangeUpdateId: 7,
        receivedAt: 1_700_000_000_000,
        isStale: false,
        source: "BINANCE_ORACLE",
      }),
    });

    await wsServer.attach(httpServer);

    await new Promise<void>((resolve) => {
      httpServer!.listen(0, "127.0.0.1", () => resolve());
    });
    const { port } = httpServer.address() as AddressInfo;

    const client = new WebSocket(`ws://127.0.0.1:${port}/ws`, {
      autoPong: options?.autoPong ?? true,
    });
    openSockets.push(client);
    await waitForOpen(client);

    return { bus, channels, wsServer, client };
  }

  it("handles JSON ping/pong, instant orderbook & ticker subscribe pushes, unsubscribe, and errors", async () => {
    const { bus, client } = await startHarness();

    const pongPromise = nextJsonMessage(client);
    client.send(JSON.stringify({ op: "ping" }));
    expect(await pongPromise).toEqual({ op: "pong" });

    // Unknown market fails cleanly with structured error
    const errPromise = nextJsonMessage(client);
    client.send(JSON.stringify({ op: "subscribe", channel: "orderbook:DOGE_USDT" }));
    expect(await errPromise).toMatchObject({ op: "error", code: "UNKNOWN_MARKET" });

    // Subscribing to orderbook immediately sends ack + snapshot
    const messages: Record<string, unknown>[] = [];
    const collectPromise = new Promise<void>((resolve) => {
      const handler = (raw: WebSocket.RawData) => {
        messages.push(JSON.parse(raw.toString()) as Record<string, unknown>);
        if (messages.length === 2) {
          client.off("message", handler);
          resolve();
        }
      };
      client.on("message", handler);
    });
    client.send(JSON.stringify({ op: "subscribe", channel: "orderbook:BTC_USDT" }));
    await collectPromise;

    expect(messages[0]).toEqual({ op: "subscribed", channel: "orderbook:BTC_USDT" });
    expect(messages[1]).toEqual({
      channel: "orderbook:BTC_USDT",
      type: "snapshot",
      sequence: "42",
      data: {
        symbol: "BTC_USDT",
        bids: [["95000", "0.5"]],
        asks: [["95100", "0.25"]],
        lastSequence: "42",
      },
    });

    // Live orderbook update from EventBus pushes to subscriber
    const updatePromise = nextJsonMessage(client);
    bus.publish("orderbook:changed", {
      marketSymbol: "BTC_USDT",
      snapshot: {
        marketId: "mkt-btc",
        bids: [["95050", "0.3"]],
        asks: [],
        lastSequence: "43",
      },
    });
    expect(await updatePromise).toMatchObject({
      channel: "orderbook:BTC_USDT",
      type: "snapshot",
      sequence: "43",
    });

    // Unsubscribe stops future updates
    const unsubPromise = nextJsonMessage(client);
    client.send(JSON.stringify({ op: "unsubscribe", channel: "orderbook:BTC_USDT" }));
    expect(await unsubPromise).toEqual({ op: "unsubscribed", channel: "orderbook:BTC_USDT" });
  });

  it("maps ticker:updated externalSymbol to market channel and terminates silent zombie sockets on heartbeat", async () => {
    const { bus, channels, wsServer: serverInstance, client } = await startHarness({ autoPong: false });

    const tickerInitialMessages: Record<string, unknown>[] = [];
    await new Promise<void>((resolve) => {
      const handler = (raw: WebSocket.RawData) => {
        tickerInitialMessages.push(JSON.parse(raw.toString()) as Record<string, unknown>);
        if (tickerInitialMessages.length === 2) {
          client.off("message", handler);
          resolve();
        }
      };
      client.on("message", handler);
      client.send(JSON.stringify({ op: "subscribe", channel: "ticker:BTC_USDT" }));
    });
    expect(tickerInitialMessages[1]).toMatchObject({
      channel: "ticker:BTC_USDT",
      type: "ticker",
      data: { symbol: "BTC_USDT", midPrice: "95005" },
    });

    const liveTickerPromise = nextJsonMessage(client);
    bus.publish("ticker:updated", {
      externalSymbol: "BTCUSDT",
      snapshot: {
        externalSymbol: "BTCUSDT",
        bestBid: new Prisma.Decimal("96000"),
        bestAsk: new Prisma.Decimal("96010"),
        bestBidQty: new Prisma.Decimal("1"),
        bestAskQty: new Prisma.Decimal("1"),
        midPrice: new Prisma.Decimal("96005"),
        spread: new Prisma.Decimal("10"),
        spreadBps: new Prisma.Decimal("1.04"),
        exchangeUpdateId: 8,
        receivedAt: 1_700_000_005_000,
        isStale: false,
        source: "BINANCE_ORACLE",
      },
    });
    expect(await liveTickerPromise).toMatchObject({
      channel: "ticker:BTC_USDT",
      type: "ticker",
      data: { symbol: "BTC_USDT", midPrice: "96005" },
    });

    // First heartbeat marks alive=false and pings; client has autoPong=false so pong never arrives
    serverInstance.runHeartbeatTick();
    const closedPromise = new Promise<void>((resolve) => {
      client.once("close", () => resolve());
    });
    // Second heartbeat sees alive===false -> terminates zombie and cleans channel subscriptions
    serverInstance.runHeartbeatTick();
    await closedPromise;

    expect(channels.getClientCount()).toBe(0);
    expect(channels.getActiveChannelCount()).toBe(0);
  });
});

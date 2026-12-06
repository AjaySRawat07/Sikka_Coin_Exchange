import http from "node:http";
import type { AddressInfo } from "node:net";
import { describe, it, expect, beforeEach, afterEach, afterAll } from "vitest";
import { AssetType, MarketStatus, OrderSide, Prisma, UserStatus } from "@prisma/client";
import app from "../../src/app.js";
import prisma from "../../src/config/prisma.js";
import { depositService } from "../../src/modules/deposit/deposit.service.js";
import { BinanceOracleClient } from "../../src/modules/market-data/binance-oracle.client.js";
import { orderService } from "../../src/modules/order/order.service.js";
import { ChannelManager } from "../../src/modules/realtime/channel.manager.js";
import { eventBus } from "../../src/modules/realtime/event-bus.js";
import { RealtimeWsServer } from "../../src/modules/realtime/ws.server.js";
import { tradeService } from "../../src/modules/trade/trade.service.js";
import { resetTestDatabase } from "./helpers/db-reset.js";

function waitForNativeOpen(ws: globalThis.WebSocket): Promise<void> {
  if (ws.readyState === globalThis.WebSocket.OPEN) {
    return Promise.resolve();
  }
  return new Promise((resolve, reject) => {
    const onOpen = () => {
      ws.removeEventListener("error", onError);
      resolve();
    };
    const onError = () => {
      ws.removeEventListener("open", onOpen);
      reject(new Error("WebSocket failed to open"));
    };
    ws.addEventListener("open", onOpen, { once: true });
    ws.addEventListener("error", onError, { once: true });
  });
}

function createMessageQueue(ws: globalThis.WebSocket) {
  const queue: Array<Record<string, unknown>> = [];
  const waiters: Array<(msg: Record<string, unknown>) => void> = [];

  ws.addEventListener("message", (event) => {
    const parsed = JSON.parse(String(event.data)) as Record<string, unknown>;
    const waiter = waiters.shift();
    if (waiter) {
      waiter(parsed);
      return;
    }
    queue.push(parsed);
  });

  return {
    async nextMatching(
      predicate: (msg: Record<string, unknown>) => boolean,
      timeoutMs: number = 3_000,
    ): Promise<Record<string, unknown>> {
      const idx = queue.findIndex(predicate);
      if (idx !== -1) {
        return queue.splice(idx, 1)[0]!;
      }

      return new Promise((resolve, reject) => {
        const timer = setTimeout(() => {
          reject(new Error("Timed out waiting for expected WebSocket message"));
        }, timeoutMs);

        const waitNext = () => {
          waiters.push((msg) => {
            if (predicate(msg)) {
              clearTimeout(timer);
              resolve(msg);
            } else {
              queue.push(msg);
              waitNext();
            }
          });
        };
        waitNext();
      });
    },
  };
}

describe("Public WebSocket Live Streaming (Real PostgreSQL sikka_test)", () => {
  let makerId: string;
  let takerId: string;
  let httpServer: http.Server | null = null;
  let wsServer: RealtimeWsServer | null = null;
  let clientWs: globalThis.WebSocket | null = null;

  beforeEach(async () => {
    await resetTestDatabase();
    eventBus.removeAllListeners();

    const btc = await prisma.asset.create({
      data: {
        symbol: "BTC",
        name: "Bitcoin",
        type: AssetType.CRYPTO,
        precision: 8,
        minDeposit: new Prisma.Decimal("0.0001"),
        minWithdrawal: new Prisma.Decimal("0.0005"),
        isActive: true,
      },
    });

    const usdt = await prisma.asset.create({
      data: {
        symbol: "USDT",
        name: "Tether USD",
        type: AssetType.CRYPTO,
        precision: 6,
        minDeposit: new Prisma.Decimal("10"),
        minWithdrawal: new Prisma.Decimal("10"),
        isActive: true,
      },
    });

    await prisma.market.create({
      data: {
        symbol: "BTC_USDT",
        baseAssetId: btc.id,
        quoteAssetId: usdt.id,
        status: MarketStatus.TRADING,
        tickSize: new Prisma.Decimal("0.01"),
        stepSize: new Prisma.Decimal("0.00001"),
        minQty: new Prisma.Decimal("0.0001"),
        minNotional: new Prisma.Decimal("10"),
        makerFeeRate: new Prisma.Decimal("0.001"),
        takerFeeRate: new Prisma.Decimal("0.001"),
        externalSymbol: "BTCUSDT",
      },
    });

    const maker = await prisma.user.create({
      data: {
        email: "ws-maker@sikka.test",
        passwordHash: "hashed-pw",
        status: UserStatus.ACTIVE,
      },
    });
    makerId = maker.id;

    const taker = await prisma.user.create({
      data: {
        email: "ws-taker@sikka.test",
        passwordHash: "hashed-pw",
        status: UserStatus.ACTIVE,
      },
    });
    takerId = taker.id;

    await depositService.createDeposit({
      userId: makerId,
      assetSymbol: "BTC",
      amount: "2",
      idempotencyKey: "ws-maker-btc",
    });

    await depositService.createDeposit({
      userId: takerId,
      assetSymbol: "USDT",
      amount: "50000",
      idempotencyKey: "ws-taker-usdt",
    });

    await tradeService.hydrateBooks();

    httpServer = http.createServer(app);
    wsServer = new RealtimeWsServer({
      eventBus,
      channelManager: new ChannelManager(),
      heartbeatIntervalMs: 0,
    });
    await wsServer.attach(httpServer);

    await new Promise<void>((resolve) => {
      httpServer!.listen(0, "127.0.0.1", () => resolve());
    });
  });

  afterEach(async () => {
    if (clientWs) {
      if (
        clientWs.readyState === globalThis.WebSocket.OPEN ||
        clientWs.readyState === globalThis.WebSocket.CONNECTING
      ) {
        clientWs.close();
      }
      clientWs = null;
    }

    if (wsServer) {
      await wsServer.close();
      wsServer = null;
    }

    if (httpServer) {
      await new Promise<void>((resolve) => httpServer!.close(() => resolve()));
      httpServer = null;
    }

    eventBus.removeAllListeners();
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  it("streams live trade JSON and orderbook snapshots when crossing orders settle in Postgres", async () => {
    const { port } = httpServer!.address() as AddressInfo;
    clientWs = new globalThis.WebSocket(`ws://127.0.0.1:${port}/ws`);
    const messages = createMessageQueue(clientWs);
    await waitForNativeOpen(clientWs);

    clientWs.send(JSON.stringify({ op: "subscribe", channel: "trades:BTC_USDT" }));
    expect(
      await messages.nextMatching(
        (m) => m.op === "subscribed" && m.channel === "trades:BTC_USDT",
      ),
    ).toEqual({ op: "subscribed", channel: "trades:BTC_USDT" });

    clientWs.send(JSON.stringify({ op: "subscribe", channel: "orderbook:BTC_USDT" }));
    const initialSnap = await messages.nextMatching(
      (m) => m.channel === "orderbook:BTC_USDT" && m.type === "snapshot",
    );
    expect(initialSnap).toMatchObject({
      channel: "orderbook:BTC_USDT",
      type: "snapshot",
      data: { symbol: "BTC_USDT", bids: [], asks: [] },
    });

    // Place resting maker SELL 0.25 BTC @ 60000
    const makerResult = await orderService.placeLimitOrder({
      userId: makerId,
      marketSymbol: "BTC_USDT",
      side: OrderSide.SELL,
      price: "60000",
      quantity: "0.25",
      idempotencyKey: "ws-maker-sell-1",
    });

    const bookAfterMaker = await messages.nextMatching(
      (m) =>
        m.channel === "orderbook:BTC_USDT" &&
        m.type === "snapshot" &&
        Array.isArray((m.data as { asks?: unknown[] }).asks) &&
        ((m.data as { asks: unknown[] }).asks.length === 1),
    );
    expect((bookAfterMaker.data as { asks: [string, string][] }).asks).toEqual([
      ["60000", "0.25"],
    ]);

    // Place crossing taker BUY 0.10 BTC @ 60500 (executes at maker price 60000)
    await orderService.placeLimitOrder({
      userId: takerId,
      marketSymbol: "BTC_USDT",
      side: OrderSide.BUY,
      price: "60500",
      quantity: "0.10",
      idempotencyKey: "ws-taker-buy-1",
    });

    const tradeMsg = await messages.nextMatching(
      (m) => m.channel === "trades:BTC_USDT" && m.type === "trade",
    );
    expect(tradeMsg).toMatchObject({
      channel: "trades:BTC_USDT",
      type: "trade",
      data: {
        marketSymbol: "BTC_USDT",
        price: "60000",
        quantity: "0.1",
        quoteAmount: "6000",
        takerSide: "BUY",
      },
    });
    const tradeData = tradeMsg.data as Record<string, unknown>;
    expect(tradeData.buyerId).toBeUndefined();
    expect(tradeData.sellerId).toBeUndefined();
    expect(tradeData.buyerFee).toBeUndefined();

    const bookAfterFill = await messages.nextMatching(
      (m) =>
        m.channel === "orderbook:BTC_USDT" &&
        m.type === "snapshot" &&
        ((m.data as { asks: [string, string][] }).asks[0]?.[1] === "0.15"),
    );
    expect((bookAfterFill.data as { asks: [string, string][] }).asks).toEqual([
      ["60000", "0.15"],
    ]);

    // Cancelling remainder pushes empty ask book
    await orderService.cancelOrder(makerId, makerResult.order.id);
    const bookAfterCancel = await messages.nextMatching(
      (m) =>
        m.channel === "orderbook:BTC_USDT" &&
        m.type === "snapshot" &&
        ((m.data as { asks: [string, string][] }).asks.length === 0),
    );
    expect((bookAfterCancel.data as { asks: unknown[] }).asks).toEqual([]);
  });

  it("streams live ticker updates from BinanceOracleClient and replies to JSON ping", async () => {
    const { port } = httpServer!.address() as AddressInfo;
    clientWs = new globalThis.WebSocket(`ws://127.0.0.1:${port}/ws`);
    const messages = createMessageQueue(clientWs);
    await waitForNativeOpen(clientWs);

    clientWs.send(JSON.stringify({ op: "ping" }));
    expect(await messages.nextMatching((m) => m.op === "pong")).toEqual({ op: "pong" });

    clientWs.send(JSON.stringify({ op: "subscribe", channel: "ticker:BTC_USDT" }));
    expect(
      await messages.nextMatching(
        (m) => m.op === "subscribed" && m.channel === "ticker:BTC_USDT",
      ),
    ).toEqual({ op: "subscribed", channel: "ticker:BTC_USDT" });

    const oracle = new BinanceOracleClient({ tickerEmitIntervalMs: 0 });
    oracle.ingestRawPayload(
      JSON.stringify({
        stream: "btcusdt@bookTicker",
        data: {
          u: 101,
          s: "BTCUSDT",
          b: "60000.00",
          B: "2.0",
          a: "60010.00",
          A: "1.5",
        },
      }),
      1_700_000_000_000,
    );

    const tickerMsg = await messages.nextMatching(
      (m) => m.channel === "ticker:BTC_USDT" && m.type === "ticker",
    );
    expect(tickerMsg).toMatchObject({
      channel: "ticker:BTC_USDT",
      type: "ticker",
      data: {
        symbol: "BTC_USDT",
        externalSymbol: "BTCUSDT",
        bestBid: "60000",
        bestAsk: "60010",
        midPrice: "60005",
      },
    });

    await oracle.stop();
  });
});

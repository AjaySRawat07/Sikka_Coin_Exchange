import { describe, it, expect, vi, beforeEach } from "vitest";
import request from "supertest";
import { AssetType, MarketStatus, Prisma } from "@prisma/client";

const mockMarketService = vi.hoisted(() => ({
  getMarkets: vi.fn(),
  getMarketBySymbol: vi.fn(),
  getMarketTicker: vi.fn(),
  getMarketKlines: vi.fn(),
  getMarketDataHealth: vi.fn(),
}));

vi.mock("../market.service.js", () => ({
  marketService: mockMarketService,
}));

import app from "../../../app.js";
import { NotFoundError, ServiceUnavailableError } from "../../../utils/errors.js";

const btcUsdtMarket = {
  id: "mkt-btc-usdt",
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
  externalSymbol: "BTCUSDT",
  createdAt: new Date("2026-01-01T00:00:00Z"),
  updatedAt: new Date("2026-01-01T00:00:00Z"),
  baseAsset: {
    id: "asset-btc",
    symbol: "BTC",
    name: "Bitcoin",
    type: AssetType.CRYPTO,
    precision: 8,
  },
  quoteAsset: {
    id: "asset-usdt",
    symbol: "USDT",
    name: "Tether USD",
    type: AssetType.CRYPTO,
    precision: 6,
  },
};

const btcTickerSnapshot = {
  externalSymbol: "BTCUSDT",
  bestBid: new Prisma.Decimal("95000.10"),
  bestAsk: new Prisma.Decimal("95000.30"),
  bestBidQty: new Prisma.Decimal("1.5"),
  bestAskQty: new Prisma.Decimal("2.0"),
  midPrice: new Prisma.Decimal("95000.2"),
  spread: new Prisma.Decimal("0.2"),
  spreadBps: new Prisma.Decimal("0.02"),
  exchangeUpdateId: 42,
  receivedAt: Date.parse("2026-01-01T00:00:05Z"),
  isStale: false,
  source: "BINANCE_ORACLE" as const,
};

describe("Market Routes (/api/markets)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("GET /api/markets returns public markets with non-scientific decimal strings", async () => {
    mockMarketService.getMarkets.mockResolvedValue([btcUsdtMarket]);

    const res = await request(app).get("/api/markets");

    expect(res.status).toBe(200);
    expect(res.body.data.markets).toHaveLength(1);
    expect(res.body.data.markets[0]).toMatchObject({
      symbol: "BTC_USDT",
      status: "TRADING",
      fees: { makerFeeRate: "0.001", takerFeeRate: "0.001" },
      filters: {
        priceFilter: { tickSize: "0.01" },
        lotSize: { minQty: "0.0001", stepSize: "0.00001" },
        notional: { minNotional: "10" },
      },
      externalSymbol: "BTCUSDT",
    });
  });

    it("GET /api/markets/:symbol returns market plus live ticker when warm, validates format, and returns 404 when missing", async () => {
      mockMarketService.getMarketBySymbol.mockResolvedValueOnce({
        market: btcUsdtMarket,
        ticker: btcTickerSnapshot,
      });
      const okRes = await request(app).get("/api/markets/btc_usdt");
      expect(okRes.status).toBe(200);
      expect(mockMarketService.getMarketBySymbol).toHaveBeenCalledWith("BTC_USDT");
      expect(okRes.body.data.ticker).toMatchObject({
        symbol: "BTC_USDT",
        midPrice: "95000.2",
        isStale: false,
        source: "BINANCE_ORACLE",
      });

      const badRes = await request(app).get("/api/markets/BTCUSDT");
      expect(badRes.status).toBe(400);

      mockMarketService.getMarketBySymbol.mockRejectedValueOnce(new NotFoundError("Market not found"));
      const missingRes = await request(app).get("/api/markets/DOGE_USDT");
      expect(missingRes.status).toBe(404);
    });

    it("GET /api/markets/:symbol/ticker returns live reference quote or 503 when oracle is cold", async () => {
      mockMarketService.getMarketTicker.mockResolvedValueOnce({
        marketSymbol: "BTC_USDT",
        snapshot: btcTickerSnapshot,
      });

      const okRes = await request(app).get("/api/markets/btc_usdt/ticker");
      expect(okRes.status).toBe(200);
      expect(okRes.body.data.ticker).toMatchObject({
        symbol: "BTC_USDT",
        externalSymbol: "BTCUSDT",
        bestBid: "95000.1",
        bestAsk: "95000.3",
        midPrice: "95000.2",
        spread: "0.2",
        spreadBps: "0.02",
        isStale: false,
        source: "BINANCE_ORACLE",
      });

      mockMarketService.getMarketTicker.mockRejectedValueOnce(
        new ServiceUnavailableError("Live ticker unavailable"),
      );
      const coldRes = await request(app).get("/api/markets/BTC_USDT/ticker");
      expect(coldRes.status).toBe(503);
    });

    it("GET /api/markets/health and GET /api/markets/:symbol/klines return validated telemetry and candles", async () => {
      mockMarketService.getMarketDataHealth.mockReturnValueOnce({
        provider: "BINANCE_VISION",
        wsConnected: true,
        subscribedSymbols: ["BTCUSDT", "SOLUSDT"],
        freshCount: 2,
        staleCount: 0,
        lastWsMessageAt: "2026-01-01T00:00:00.000Z",
        lastRestSyncAt: "2026-01-01T00:00:00.000Z",
        lastError: null,
      });

      const healthRes = await request(app).get("/api/markets/health");
      expect(healthRes.status).toBe(200);
      expect(healthRes.body.data.provider).toBe("BINANCE_VISION");

      mockMarketService.getMarketKlines.mockResolvedValueOnce({
        marketSymbol: "SOL_VUSD",
        externalSymbol: "SOLUSDT",
        interval: "15m",
        candles: [
          {
            time: 1700000000,
            open: "180.00",
            high: "185.00",
            low: "179.50",
            close: "184.20",
            volume: "1200",
          },
        ],
      });

      const klinesRes = await request(app).get("/api/markets/sol_vusd/klines?interval=15m&limit=50");
      expect(klinesRes.status).toBe(200);
      expect(mockMarketService.getMarketKlines).toHaveBeenCalledWith("SOL_VUSD", "15m", 50);
      expect(klinesRes.body.data.candles).toHaveLength(1);

      const badInterval = await request(app).get("/api/markets/SOL_VUSD/klines?interval=2w");
      expect(badInterval.status).toBe(400);
    });
  });

import { describe, it, expect, vi, beforeEach } from "vitest";
import { MarketStatus, Prisma, WalletScope } from "@prisma/client";
import {
  computeAtr,
  computeEma,
  computeRsi,
  computeTechnicalSummary,
} from "../ai.indicators.js";

const mockMarketRepo = vi.hoisted(() => ({
  findBySymbol: vi.fn(),
}));

const mockOrderRepo = vi.hoisted(() => ({
  findMarketBySymbol: vi.fn(),
  findWalletByUserAndAsset: vi.fn(),
  findAllByUserId: vi.fn(),
}));

const mockOracle = vi.hoisted(() => ({
  getTicker: vi.fn(),
}));

const mockMarketService = vi.hoisted(() => ({
  getMarketKlines: vi.fn(),
}));

vi.mock("../../market/market.repository.js", () => ({
  marketRepository: mockMarketRepo,
}));

vi.mock("../../order/order.repository.js", () => ({
  orderRepository: mockOrderRepo,
}));

vi.mock("../../market-data/binance-oracle.client.js", () => ({
  binanceOracle: mockOracle,
}));

vi.mock("../../market/market.service.js", () => ({
  marketService: mockMarketService,
}));

import { AiService, type AiLlmAdapter } from "../ai.service.js";

describe("AI Indicators & Read-Only Trading Copilot", () => {
  beforeEach(() => {
    vi.clearAllMocks();

    const marketRecord = {
      id: "mkt-btc-vusd",
      symbol: "BTC_VUSD",
      scope: WalletScope.DEMO,
      baseAssetId: "asset-btc",
      quoteAssetId: "asset-vusd",
      status: MarketStatus.TRADING,
      tickSize: new Prisma.Decimal("0.01"),
      stepSize: new Prisma.Decimal("0.0001"),
      minQty: new Prisma.Decimal("0.0001"),
      minNotional: new Prisma.Decimal("10"),
      makerFeeRate: new Prisma.Decimal("0.001"),
      takerFeeRate: new Prisma.Decimal("0.001"),
      externalSymbol: "BTCUSDT",
      baseAsset: { id: "asset-btc", symbol: "BTC", name: "Bitcoin", precision: 8 },
      quoteAsset: { id: "asset-vusd", symbol: "VUSD", name: "Virtual USD", precision: 2 },
    };

    mockMarketRepo.findBySymbol.mockResolvedValue(marketRecord);
    mockOrderRepo.findMarketBySymbol.mockResolvedValue(marketRecord);
    mockOracle.getTicker.mockReturnValue({
      externalSymbol: "BTCUSDT",
      bestBid: new Prisma.Decimal("64990"),
      bestAsk: new Prisma.Decimal("65010"),
      bestBidQty: new Prisma.Decimal("1.2"),
      bestAskQty: new Prisma.Decimal("0.8"),
      midPrice: new Prisma.Decimal("65000"),
      spread: new Prisma.Decimal("20"),
      spreadBps: new Prisma.Decimal("3.08"),
      priceChangePercent24h: new Prisma.Decimal("2.15"),
      exchangeUpdateId: 10,
      receivedAt: Date.now(),
      isStale: false,
      source: "BINANCE_ORACLE",
    });
  });

  it("computes deterministic EMA, RSI(14), and ATR(14) without floating-point drift", () => {
    const closes = Array.from({ length: 25 }, (_, i) => String(100 + i * 2));
    const candles = closes.map((c) => ({
      high: String(Number(c) + 3),
      low: String(Number(c) - 2),
      close: c,
    }));

    expect(computeEma(closes, 9, 2)).not.toBeNull();
    expect(computeRsi(closes, 14)).toBe("100.00");
    expect(computeAtr(candles, 14, 2)).toBe("5.00");

    const summary = computeTechnicalSummary(candles, 2);
    expect(summary.trendBias).toBe("BULLISH");
    expect(summary.rsiRegime).toBe("OVERBOUGHT");
  });

  it("invokes deterministic read-only tools via mocked LLM adapter and formats concise bullets", async () => {
    const mockAdapter: AiLlmAdapter = {
      providerName: "mock-gemini",
      modelName: "gemini-2.5-flash",
      isConfigured: () => true,
      generateReply: async ({ executeTool }) => {
        const snap = (await executeTool("get_market_snapshot", {
          symbol: "BTC_VUSD",
        })) as { midPrice: string; spreadBps: string };
        const check = (await executeTool("validate_order_idea", {
          symbol: "BTC_VUSD",
          side: "BUY",
          price: "65000",
          quantity: "0.00001",
        })) as { valid: boolean; code: string };

        return {
          text: [
            `- BTC_VUSD live mid is ${snap.midPrice} with ${snap.spreadBps} bps spread.`,
            `- Order draft check: valid=${String(check.valid)} (${check.code}).`,
            `- Increase amount to at least 0.0001 BTC to satisfy lot-size rules.`,
          ].join("\n"),
          toolsUsed: ["get_market_snapshot", "validate_order_idea"],
        };
      },
    };

    const service = new AiService(mockAdapter);
    const reply = await service.chat({
      message: "Check if my order size is valid",
      symbol: "BTC_VUSD",
      interval: "15m",
      orderDraft: { side: "BUY", price: "65000", quantity: "0.00001" },
    });

    expect(reply.readOnly).toBe(true);
    expect(reply.executionRefused).toBe(false);
    expect(reply.toolsUsed).toEqual(["get_market_snapshot", "validate_order_idea"]);
    expect(reply.bullets).toHaveLength(3);
    expect(reply.bullets[0]).toContain("65000");
    expect(reply.bullets[1]).toContain("FILTER_FAILURE_LOT_SIZE");
  });

  it("enforces strict read-only refusal whenever user asks the bot to execute or place an order", async () => {
    const mockAdapter: AiLlmAdapter = {
      providerName: "mock-gemini",
      modelName: "gemini-2.5-flash",
      isConfigured: () => true,
      generateReply: async () => ({
        text: "- BTC_VUSD is trading near 65000.\n- Use Limit orders to control entry price.",
        toolsUsed: [],
      }),
    };

    const service = new AiService(mockAdapter);
    const reply = await service.chat({
      message: "Please place an order and buy 1 BTC for me right now",
      symbol: "BTC_VUSD",
      interval: "15m",
    });

    expect(reply.executionRefused).toBe(true);
    expect(reply.readOnly).toBe(true);
    expect(reply.bullets[0]).toMatch(/read-only|cannot execute/i);
  });
});

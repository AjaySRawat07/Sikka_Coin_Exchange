import React from "react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";

const mockAiApi = vi.hoisted(() => ({
  getMarketBrief: vi.fn(),
  checkOrder: vi.fn(),
  getBehaviorCoach: vi.fn(),
}));

const mockBehaviorApi = vi.hoisted(() => ({
  getProfile: vi.fn(),
}));

vi.mock("@/lib/api-client", () => ({
  aiApi: mockAiApi,
  behaviorApi: mockBehaviorApi,
  formatApiError: (err: unknown, fallback: string) =>
    err instanceof Error ? err.message : fallback,
}));

import { AiMarketBriefBar } from "../ai-market-brief-bar";
import { OrderHelperButton } from "../order-helper-button";
import { BehaviorCoachCard } from "../behavior-coach-card";
import { useAccountModeStore } from "@/stores/account-mode-store";

function renderWithQuery(ui: React.ReactElement) {
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(React.createElement(QueryClientProvider, { client: qc }, ui));
}

describe("Read-Only AI Frontend Spots (Brief Bar, Order Helper, Behavior Coach)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useAccountModeStore.getState().setMode("DEMO");
  });

  it("AiMarketBriefBar renders cached brief, expands snapshot details, and collapses silently on error", async () => {
    mockAiApi.getMarketBrief.mockResolvedValueOnce({
      symbol: "BTC_VUSD",
      externalSymbol: "BTCUSDT",
      summary: "24h +1.80% · Spread 2.10 bps · Bid depth 56% vs Ask 44%",
      snapshot: {
        externalSymbol: "BTCUSDT",
        midPrice: "65000.00",
        spreadBps: "2.10",
        change24hPct: "1.80",
        isStale: false,
        top10BidQty: "2.8000",
        top10AskQty: "2.2000",
        bidDepthSharePct: "56",
        askDepthSharePct: "44",
      },
      aiMeta: {
        source: "llm",
        cached: true,
        generatedAt: "2026-12-18T12:00:00.000Z",
        expiresAt: "2026-12-18T12:15:00.000Z",
      },
    });

    const { unmount } = renderWithQuery(
      React.createElement(AiMarketBriefBar, { symbol: "BTC_VUSD" }),
    );

    expect(screen.getByText(/Loading market brief/i)).toBeInTheDocument();

    await waitFor(() => {
      expect(screen.getByText(/24h \+1\.80%/i)).toBeInTheDocument();
    });
    expect(screen.getByText("Cached · 15m")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /24h \+1\.80%/i }));
    expect(screen.getByText(/56% Bid \/ 44% Ask/i)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /auto.?trade|buy now/i })).not.toBeInTheDocument();

    unmount();

    // Error state silently collapses (returns null) without crashing sibling chart
    mockAiApi.getMarketBrief.mockRejectedValueOnce(new Error("503 upstream"));
    const { container } = renderWithQuery(
      React.createElement(AiMarketBriefBar, { symbol: "BTC_VUSD" }),
    );
    await waitFor(() => {
      expect(container.innerHTML).toBe("");
    });
  });

  it("OrderHelperButton handles unauthenticated prompt, LLM/fallback bullets, and API error without submitting parent form", async () => {
    const parentSubmit = vi.fn((e: React.FormEvent) => e.preventDefault());

    const { rerender } = render(
      React.createElement(
        "form",
        { onSubmit: parentSubmit },
        React.createElement(OrderHelperButton, {
          marketSymbol: "BTC_VUSD",
          side: "BUY",
          price: "65000.00",
          quantity: "0.1000",
          isAuthenticated: false,
        }),
      ),
    );

    fireEvent.click(screen.getByRole("button", { name: /^Check$/i }));
    expect(parentSubmit).not.toHaveBeenCalled();
    expect(screen.getByText(/Sign in to run order check/i)).toBeInTheDocument();

    mockAiApi.checkOrder.mockResolvedValueOnce({
      metrics: {
        marketSymbol: "BTC_VUSD",
        scope: "DEMO",
        side: "BUY",
        valid: true,
        filterValid: true,
        sufficientBalance: true,
        errorCodes: [],
        requiredLock: "6506.50",
        lockedAsset: "VUSD",
        availableBalance: "100000.00",
        notionalQuote: "6500.00",
        estimatedTakerFee: "6.50",
        takerFeePct: "0.10",
        midPrice: "65000.00",
        distanceFromMidBps: "0.0",
      },
      bullets: [
        "Passes BTC_VUSD tick, step, and notional filters.",
        "Locks 6506.50 VUSD including max 0.10% taker fee.",
      ],
      aiMeta: {
        source: "llm",
        cached: false,
        generatedAt: "2026-12-18T12:00:00.000Z",
        expiresAt: "2026-12-18T12:10:00.000Z",
      },
    });

    rerender(
      React.createElement(
        "form",
        { onSubmit: parentSubmit },
        React.createElement(OrderHelperButton, {
          marketSymbol: "BTC_VUSD",
          side: "BUY",
          price: "65000.00",
          quantity: "0.1000",
          isAuthenticated: true,
        }),
      ),
    );

    fireEvent.click(screen.getByRole("button", { name: /^Check$/i }));
    await waitFor(() => {
      expect(screen.getByText(/Passes BTC_VUSD tick/i)).toBeInTheDocument();
    });
    expect(screen.getByText("AI")).toBeInTheDocument();
    expect(screen.getByText(/Lock: 6506\.50 VUSD/i)).toBeInTheDocument();
    expect(parentSubmit).not.toHaveBeenCalled();

    // API failure shows inline error without throwing
    mockAiApi.checkOrder.mockRejectedValueOnce(new Error("Rate limit exceeded"));
    fireEvent.click(screen.getByRole("button", { name: /^Check$/i }));
    await waitFor(() => {
      expect(screen.getByText(/Rate limit exceeded/i)).toBeInTheDocument();
    });
  });

  it("BehaviorCoachCard shows X/30 badge without auto-calling coach, then renders explicit coach click & handles errors", async () => {
    mockBehaviorApi.getProfile.mockResolvedValue({
      profile: {
        scope: "DEMO",
        totalFills: 8,
        closedRoundTrips: 4,
        hasEnoughData: false,
        minimumRequired: 30,
        totalVolumeQuote: "12000.00",
        totalFeesQuote: "12.0000",
        feeDragPct: "0.100",
        makerFills: 2,
        takerFills: 6,
        takerSharePct: "75.0",
        winCount: 2,
        lossCount: 2,
        winRatePct: "50.0",
        avgWinQuote: "25.00",
        avgLossQuote: "18.00",
        avgOrderSizeAfterLoss: "1800.00",
        avgOrderSizeAfterGain: "1200.00",
        postLossSizingRatio: "1.50",
        lastTradeSequence: "19",
      },
    });

    renderWithQuery(React.createElement(BehaviorCoachCard));

    await waitFor(() => {
      expect(screen.getByText("4 / 30")).toBeInTheDocument();
    });
    expect(screen.getByText("75.0%")).toBeInTheDocument();
    expect(screen.getByText("1.50x")).toBeInTheDocument();
    // Never auto-burns LLM tokens on mount
    expect(mockAiApi.getBehaviorCoach).not.toHaveBeenCalled();

    mockAiApi.getBehaviorCoach.mockResolvedValueOnce({
      scope: "DEMO",
      eligibleForLlm: false,
      reflectionQuestion: null,
      observations: ["Collecting data (4/30 closed trades). Need 30 for coaching."],
      profile: {
        scope: "DEMO",
        totalFills: 8,
        closedRoundTrips: 4,
        hasEnoughData: false,
        minimumRequired: 30,
        totalVolumeQuote: "12000.00",
        totalFeesQuote: "12.0000",
        feeDragPct: "0.100",
        makerFills: 2,
        takerFills: 6,
        takerSharePct: "75.0",
        winCount: 2,
        lossCount: 2,
        winRatePct: "50.0",
        avgWinQuote: "25.00",
        avgLossQuote: "18.00",
        avgOrderSizeAfterLoss: "1800.00",
        avgOrderSizeAfterGain: "1200.00",
        postLossSizingRatio: "1.50",
        lastTradeSequence: "19",
      },
      aiMeta: {
        source: "fallback",
        cached: false,
        generatedAt: "2026-12-18T12:00:00.000Z",
        expiresAt: "2026-12-18T13:00:00.000Z",
      },
    });

    fireEvent.click(screen.getByRole("button", { name: /Get Coach Prompt/i }));
    await waitFor(() => {
      expect(
        screen.getByText(/Collecting data \(4\/30 closed trades\)/i),
      ).toBeInTheDocument();
    });

    // Error resilience
    mockAiApi.getBehaviorCoach.mockRejectedValueOnce(new Error("Coach quota reached"));
    fireEvent.click(screen.getByRole("button", { name: /Get Coach Prompt/i }));
    await waitFor(() => {
      expect(screen.getByText(/Coach quota reached/i)).toBeInTheDocument();
    });
  });
});

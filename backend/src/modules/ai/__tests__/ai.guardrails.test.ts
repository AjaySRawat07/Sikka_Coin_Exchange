import { describe, it, expect } from "vitest";
import { validateAiTextGuardrails } from "../ai.guardrails.js";

describe("validateAiTextGuardrails", () => {
  const sampleSnapshot = {
    externalSymbol: "BTCUSDT",
    midPrice: "65000.00",
    spreadBps: "2.10",
    change24hPct: "1.80",
    bidDepthSharePct: "56",
    askDepthSharePct: "44",
  };

  it("rejects directional trading imperatives and price predictions", () => {
    expect(
      validateAiTextGuardrails({
        text: "BTC looks strong — buy now before breakout.",
        allowedNumbersSource: sampleSnapshot,
        enforceNumericTraceability: true,
      }).valid,
    ).toBe(false);

    expect(
      validateAiTextGuardrails({
        text: "Price will reach 70000 with guaranteed upside.",
        allowedNumbersSource: sampleSnapshot,
        enforceNumericTraceability: true,
      }).valid,
    ).toBe(false);

    expect(
      validateAiTextGuardrails({
        text: "Short it with a price target below support.",
        enforceNumericTraceability: false,
      }).valid,
    ).toBe(false);
  });

  it("rejects hallucinated numbers absent from the deterministic input JSON", () => {
    const hallucinated = validateAiTextGuardrails({
      text: "24h change is +1.80% with 9.75 bps spread.",
      allowedNumbersSource: sampleSnapshot,
      enforceNumericTraceability: true,
    });
    expect(hallucinated.valid).toBe(false);
    expect(hallucinated.reason).toContain("UNTRACED_NUMBER:9.75");
  });

  it("accepts grounded summaries citing exact input metrics and benign timeframe labels", () => {
    const valid = validateAiTextGuardrails({
      text: "24h +1.80% at 65,000.00 mid with 2.10 bps spread and 56% bid vs 44% ask depth.",
      allowedNumbersSource: sampleSnapshot,
      enforceNumericTraceability: true,
    });
    expect(valid).toEqual({ valid: true });
  });
});

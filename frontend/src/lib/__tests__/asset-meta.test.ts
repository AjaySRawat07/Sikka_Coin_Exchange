import { describe, it, expect } from "vitest";
import {
  getAssetVisual,
  getDefaultPairForScope,
  getQuoteForScope,
  maskIfHidden,
  switchPairScope,
} from "../asset-meta";

describe("asset-meta helpers", () => {
  it("maps account scopes to quote assets and default pairs", () => {
    expect(getQuoteForScope("DEMO")).toBe("VUSD");
    expect(getQuoteForScope("STANDARD")).toBe("USDT");
    expect(getDefaultPairForScope("DEMO")).toBe("BTC_VUSD");
    expect(getDefaultPairForScope("STANDARD", "eth")).toBe("ETH_USDT");
  });

  it("switches an active market pair across Demo and Spot scopes", () => {
    expect(switchPairScope("SOL_VUSD", "STANDARD")).toBe("SOL_USDT");
    expect(switchPairScope("ETH_USDT", "DEMO")).toBe("ETH_VUSD");
  });

  it("returns visual metadata with fallback for unknown assets", () => {
    expect(getAssetVisual("btc").glyph).toBe("₿");
    expect(getAssetVisual("vusd").name).toBe("Virtual USD");
    expect(getAssetVisual("xyz").symbol).toBe("XYZ");
    expect(getAssetVisual("xyz").glyph).toBe("XY");
  });

  it("masks formatted values only when hideBalances is true", () => {
    expect(maskIfHidden("$100,000.00", false)).toBe("$100,000.00");
    expect(maskIfHidden("$100,000.00", true)).toBe("••••••••");
  });
});

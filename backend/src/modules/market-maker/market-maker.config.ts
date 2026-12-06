import type { MarketMakerConfig } from "./market-maker.types.js";

export function loadMarketMakerConfig(env: NodeJS.ProcessEnv = process.env): MarketMakerConfig {
  return {
    enabled: env.ENABLE_MARKET_MAKER === "true",
    botEmail: "mm-bot@sikka.internal",
    refreshIntervalMs: 3_000,
    markets: [
      {
        marketSymbol: "BTC_USDT",
        externalSymbol: "BTCUSDT",
        levels: [
          { spreadPct: "0.0005", size: "0.01000" }, // 0.05%
          { spreadPct: "0.0015", size: "0.02000" }, // 0.15%
          { spreadPct: "0.0030", size: "0.04000" }, // 0.30%
          { spreadPct: "0.0050", size: "0.06000" }, // 0.50%
        ],
        refreshTolerancePct: "0.0005",
        maxOrderAgeMs: 30_000,
        targetBaseRatio: "0.50",
        skewUpperRatio: "0.70",
        skewLowerRatio: "0.30",
      },
      {
        marketSymbol: "ETH_USDT",
        externalSymbol: "ETHUSDT",
        levels: [
          { spreadPct: "0.0005", size: "0.1000" },
          { spreadPct: "0.0015", size: "0.2500" },
          { spreadPct: "0.0030", size: "0.5000" },
          { spreadPct: "0.0050", size: "1.0000" },
        ],
        refreshTolerancePct: "0.0005",
        maxOrderAgeMs: 30_000,
        targetBaseRatio: "0.50",
        skewUpperRatio: "0.70",
        skewLowerRatio: "0.30",
      },
    ],
  };
}

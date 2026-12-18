import type { MarketMakerConfig, MarketMakerMarketConfig } from "./market-maker.types.js";

const DEFAULT_SPREADS = ["0.0005", "0.0015", "0.0030", "0.0050"] as const;

const BASE_LEVEL_SIZES: Array<{
  baseSymbol: string;
  externalSymbol: string;
  sizes: [string, string, string, string];
}> = [
  { baseSymbol: "BTC", externalSymbol: "BTCUSDT", sizes: ["0.01000", "0.02000", "0.04000", "0.06000"] },
  { baseSymbol: "ETH", externalSymbol: "ETHUSDT", sizes: ["0.1000", "0.2500", "0.5000", "1.0000"] },
  { baseSymbol: "SOL", externalSymbol: "SOLUSDT", sizes: ["1.000", "2.500", "5.000", "10.000"] },
  { baseSymbol: "BNB", externalSymbol: "BNBUSDT", sizes: ["0.500", "1.000", "2.000", "4.000"] },
  { baseSymbol: "XRP", externalSymbol: "XRPUSDT", sizes: ["200.0", "500.0", "1000.0", "2000.0"] },
  { baseSymbol: "ADA", externalSymbol: "ADAUSDT", sizes: ["500.0", "1000.0", "2500.0", "5000.0"] },
  { baseSymbol: "DOGE", externalSymbol: "DOGEUSDT", sizes: ["1000", "2500", "5000", "10000"] },
  { baseSymbol: "LTC", externalSymbol: "LTCUSDT", sizes: ["2.000", "5.000", "10.000", "20.000"] },
];

const QUOTE_ASSETS = ["USDT", "VUSD"] as const;

function buildMarketConfigs(): MarketMakerMarketConfig[] {
  const configs: MarketMakerMarketConfig[] = [];

  for (const quoteSymbol of QUOTE_ASSETS) {
    for (const pair of BASE_LEVEL_SIZES) {
      configs.push({
        marketSymbol: `${pair.baseSymbol}_${quoteSymbol}`,
        externalSymbol: pair.externalSymbol,
        levels: DEFAULT_SPREADS.map((spreadPct, idx) => ({
          spreadPct,
          size: pair.sizes[idx]!,
        })),
        refreshTolerancePct: "0.0005",
        maxOrderAgeMs: 30_000,
        targetBaseRatio: "0.50",
        skewUpperRatio: "0.70",
        skewLowerRatio: "0.30",
      });
    }
  }

  return configs;
}

export function loadMarketMakerConfig(env: NodeJS.ProcessEnv = process.env): MarketMakerConfig {
  return {
    enabled: env.ENABLE_MARKET_MAKER === "true",
    botEmail: "mm-bot@sikka.internal",
    refreshIntervalMs: 3_000,
    markets: buildMarketConfigs(),
  };
}

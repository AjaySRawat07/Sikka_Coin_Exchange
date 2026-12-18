import type { WalletScope } from "@/types/wallet";

export interface AssetVisualMeta {
  symbol: string;
  glyph: string;
  color: string;
  name: string;
}

const ASSET_VISUALS: Record<string, AssetVisualMeta> = {
  BTC: { symbol: "BTC", glyph: "₿", color: "#F7931A", name: "Bitcoin" },
  ETH: { symbol: "ETH", glyph: "Ξ", color: "#627EEA", name: "Ethereum" },
  SOL: { symbol: "SOL", glyph: "S", color: "#14F195", name: "Solana" },
  BNB: { symbol: "BNB", glyph: "B", color: "#F3BA2F", name: "BNB" },
  XRP: { symbol: "XRP", glyph: "X", color: "#38BDF8", name: "XRP" },
  ADA: { symbol: "ADA", glyph: "₳", color: "#3CC8C8", name: "Cardano" },
  DOGE: { symbol: "DOGE", glyph: "Ð", color: "#C2A633", name: "Dogecoin" },
  LTC: { symbol: "LTC", glyph: "Ł", color: "#94A3B8", name: "Litecoin" },
  USDT: { symbol: "USDT", glyph: "₮", color: "#26A17B", name: "Tether USD" },
  VUSD: { symbol: "VUSD", glyph: "$", color: "#10B981", name: "Virtual USD" },
  INR: { symbol: "INR", glyph: "₹", color: "#A78BFA", name: "Indian Rupee" },
};

export function getAssetVisual(symbol: string): AssetVisualMeta {
  const key = symbol.trim().toUpperCase();
  return (
    ASSET_VISUALS[key] ?? {
      symbol: key,
      glyph: key.slice(0, 2),
      color: "#10B981",
      name: key,
    }
  );
}

export function getQuoteForScope(scope: WalletScope): "VUSD" | "USDT" {
  return scope === "DEMO" ? "VUSD" : "USDT";
}

export function getDefaultPairForScope(scope: WalletScope, baseSymbol = "BTC"): string {
  return `${baseSymbol.toUpperCase()}_${getQuoteForScope(scope)}`;
}

export function switchPairScope(currentSymbol: string, targetScope: WalletScope): string {
  const [base = "BTC"] = currentSymbol.toUpperCase().split("_");
  return `${base}_${getQuoteForScope(targetScope)}`;
}

export function maskIfHidden(formatted: string, hideBalances: boolean): string {
  return hideBalances ? "••••••••" : formatted;
}

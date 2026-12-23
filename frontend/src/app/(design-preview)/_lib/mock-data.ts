import Decimal from "decimal.js";
import type { CandlestickData, HistogramData, UTCTimestamp } from "lightweight-charts";
import { formatGroupedDecimal } from "@/lib/decimal";
import type { PreviewMode } from "./preview-config";

/* All values below are deterministic mock data (no Date.now / Math.random),
 * so prerendered HTML is stable under Cache Components. */

export interface MockMarketPair {
  base: string;
  name: string;
  price: string;
  changePct24h: string;
  high24h: string;
  low24h: string;
  spread: string;
  spreadBps: string;
  tickDecimals: number;
  qtyDecimals: number;
  minQty: string;
  tickSize: string;
  stepSize: string;
}

export const MOCK_MARKETS: MockMarketPair[] = [
  { base: "BTC", name: "Bitcoin", price: "94280.50", changePct24h: "2.48", high24h: "95140.00", low24h: "91620.00", spread: "1.50", spreadBps: "0.16", tickDecimals: 2, qtyDecimals: 4, minQty: "0.0001", tickSize: "0.01", stepSize: "0.0001" },
  { base: "ETH", name: "Ethereum", price: "3412.80", changePct24h: "1.64", high24h: "3488.20", low24h: "3340.10", spread: "0.40", spreadBps: "0.12", tickDecimals: 2, qtyDecimals: 3, minQty: "0.001", tickSize: "0.01", stepSize: "0.001" },
  { base: "SOL", name: "Solana", price: "218.45", changePct24h: "-1.18", high24h: "225.90", low24h: "214.30", spread: "0.05", spreadBps: "0.23", tickDecimals: 2, qtyDecimals: 2, minQty: "0.01", tickSize: "0.01", stepSize: "0.01" },
  { base: "BNB", name: "BNB", price: "684.20", changePct24h: "0.92", high24h: "692.00", low24h: "675.40", spread: "0.20", spreadBps: "0.29", tickDecimals: 2, qtyDecimals: 2, minQty: "0.01", tickSize: "0.01", stepSize: "0.01" },
  { base: "XRP", name: "XRP", price: "2.3410", changePct24h: "-0.74", high24h: "2.4120", low24h: "2.2950", spread: "0.0004", spreadBps: "0.17", tickDecimals: 4, qtyDecimals: 1, minQty: "1", tickSize: "0.0001", stepSize: "0.1" },
  { base: "ADA", name: "Cardano", price: "0.9842", changePct24h: "3.15", high24h: "1.0120", low24h: "0.9410", spread: "0.0002", spreadBps: "0.20", tickDecimals: 4, qtyDecimals: 1, minQty: "1", tickSize: "0.0001", stepSize: "0.1" },
  { base: "DOGE", name: "Dogecoin", price: "0.3428", changePct24h: "-2.06", high24h: "0.3590", low24h: "0.3380", spread: "0.0001", spreadBps: "0.29", tickDecimals: 4, qtyDecimals: 0, minQty: "10", tickSize: "0.0001", stepSize: "1" },
  { base: "LTC", name: "Litecoin", price: "112.60", changePct24h: "0.45", high24h: "114.90", low24h: "110.20", spread: "0.05", spreadBps: "0.44", tickDecimals: 2, qtyDecimals: 2, minQty: "0.01", tickSize: "0.01", stepSize: "0.01" },
];

/** Simulated tick path, in book-level steps away from the reference price. */
export const TICK_STEPS = [0, 4, -3, 7, -2, 3];

export function levelStep(m: MockMarketPair, mid: Decimal): Decimal {
  const tick = new Decimal(m.tickSize);
  const raw = mid.mul("0.000016").div(tick).round().mul(tick);
  return Decimal.max(tick, raw);
}

export function midAtTick(m: MockMarketPair, seq: number): Decimal {
  const ref = new Decimal(m.price);
  const steps = TICK_STEPS[seq % TICK_STEPS.length] ?? 0;
  return ref.plus(levelStep(m, ref).mul(steps));
}

export function tickDirection(m: MockMarketPair, seq: number): "up" | "down" {
  if (seq === 0) return new Decimal(m.changePct24h).gte(0) ? "up" : "down";
  const cur = TICK_STEPS[seq % TICK_STEPS.length] ?? 0;
  const prev = TICK_STEPS[(seq - 1) % TICK_STEPS.length] ?? 0;
  return cur >= prev ? "up" : "down";
}

export interface BookLevel {
  price: Decimal;
  size: Decimal;
}

export interface BookRow {
  key: string;
  priceText: string;
  pricePlain: string;
  sizeText: string;
  sumText: string;
  depthPct: number;
}

export function buildBook(
  m: MockMarketPair,
  mid: Decimal,
  levels: number,
): { asks: BookLevel[]; bids: BookLevel[] } {
  const tick = new Decimal(m.tickSize);
  const spread = Decimal.max(tick, new Decimal(m.spread));
  const bestAsk = mid.plus(spread.div(2)).div(tick).ceil().mul(tick);
  const bestBid = bestAsk.minus(spread);
  const step = levelStep(m, mid);
  const sizeScale = new Decimal("94280").div(new Decimal(m.price)).sqrt();

  const asks: BookLevel[] = [];
  const bids: BookLevel[] = [];
  for (let i = 0; i < levels; i++) {
    const askWave = new Decimal(Math.abs(Math.sin(i * 1.7 + 0.4))).mul("0.9").plus("0.18");
    const bidWave = new Decimal(Math.abs(Math.cos(i * 1.3 + 0.9))).mul("0.9").plus("0.2");
    asks.push({
      price: bestAsk.plus(step.mul(i)),
      size: askWave.mul(sizeScale).toDecimalPlaces(m.qtyDecimals),
    });
    bids.push({
      price: bestBid.minus(step.mul(i)),
      size: bidWave.mul(sizeScale).toDecimalPlaces(m.qtyDecimals),
    });
  }
  return { asks, bids };
}

/** Best level first. Depth % is relative to the deepest visible row. */
export function toBookRows(levels: BookLevel[], m: MockMarketPair, prefix: string): BookRow[] {
  const cumulative: Decimal[] = [];
  let running = new Decimal(0);
  for (const level of levels) {
    running = running.plus(level.size);
    cumulative.push(running);
  }
  const max = cumulative[cumulative.length - 1] ?? new Decimal(0);

  return levels.map((level, i) => {
    const cum = cumulative[i] ?? new Decimal(0);
    return {
      key: `${prefix}-${i}`,
      priceText: formatGroupedDecimal(level.price, m.tickDecimals),
      pricePlain: level.price.toFixed(m.tickDecimals),
      sizeText: level.size.toFixed(m.qtyDecimals),
      sumText: cum.toFixed(m.qtyDecimals),
      depthPct: max.gt(0) ? cum.div(max).mul(100).toNumber() : 0,
    };
  });
}

export interface MockTradePrint {
  id: string;
  priceText: string;
  pricePlain: string;
  sizeText: string;
  time: string;
  side: "BUY" | "SELL";
}

function clock(totalSeconds: number): string {
  const h = Math.floor(totalSeconds / 3600);
  const m = Math.floor((totalSeconds % 3600) / 60);
  const s = totalSeconds % 60;
  return [h, m, s].map((v) => String(v).padStart(2, "0")).join(":");
}

export function buildTrades(m: MockMarketPair, count = 36): MockTradePrint[] {
  const ref = new Decimal(m.price);
  const step = levelStep(m, ref);
  const sizeScale = new Decimal("94280").div(ref).sqrt();
  const trades: MockTradePrint[] = [];
  let secs = 8 * 3600 + 25 * 60 + 58;

  for (let i = 0; i < count; i++) {
    const side = (i * 7 + 3) % 5 < 3 ? "BUY" : "SELL";
    const offset = Math.round(Math.sin(i * 2.1) * 2);
    const price = ref.plus(step.mul(offset));
    const size = new Decimal(Math.abs(Math.sin(i * 0.9)))
      .mul("0.4")
      .plus("0.02")
      .mul(sizeScale)
      .toDecimalPlaces(m.qtyDecimals);
    trades.push({
      id: `${m.base}-t${i}`,
      priceText: formatGroupedDecimal(price, m.tickDecimals),
      pricePlain: price.toFixed(m.tickDecimals),
      sizeText: size.toFixed(m.qtyDecimals),
      time: clock(secs),
      side,
    });
    secs -= 3 + (i % 4) * 2;
  }
  return trades;
}

export interface MockUserOrder {
  id: string;
  pair: string;
  side: "BUY" | "SELL";
  price: string;
  amount: string;
  filled: string;
  status: "OPEN" | "PARTIAL" | "FILLED" | "CANCELLED";
  time: string;
}

export const INITIAL_OPEN_ORDERS: Record<PreviewMode, MockUserOrder[]> = {
  DEMO: [
    { id: "o1", pair: "BTC / VUSD", side: "BUY", price: "93,850.00", amount: "0.2500", filled: "0.0000", status: "OPEN", time: "08:19:14" },
    { id: "o2", pair: "BTC / VUSD", side: "SELL", price: "95,100.00", amount: "0.1500", filled: "0.0500", status: "PARTIAL", time: "08:04:42" },
    { id: "o3", pair: "ETH / VUSD", side: "BUY", price: "3,380.00", amount: "1.200", filled: "0.000", status: "OPEN", time: "07:58:03" },
    { id: "o4", pair: "SOL / VUSD", side: "SELL", price: "224.50", amount: "12.00", filled: "4.00", status: "PARTIAL", time: "07:41:27" },
    { id: "o5", pair: "BTC / VUSD", side: "BUY", price: "92,900.00", amount: "0.1000", filled: "0.0000", status: "OPEN", time: "07:12:55" },
  ],
  STANDARD: [
    { id: "s1", pair: "BTC / USDT", side: "BUY", price: "93,600.00", amount: "0.0800", filled: "0.0000", status: "OPEN", time: "08:11:05" },
    { id: "s2", pair: "ETH / USDT", side: "SELL", price: "3,520.00", amount: "0.500", filled: "0.000", status: "OPEN", time: "07:49:31" },
    { id: "s3", pair: "BTC / USDT", side: "SELL", price: "96,400.00", amount: "0.0400", filled: "0.0100", status: "PARTIAL", time: "07:02:18" },
  ],
};

export const MOCK_ORDER_HISTORY: Record<PreviewMode, MockUserOrder[]> = {
  DEMO: [
    { id: "h1", pair: "BTC / VUSD", side: "BUY", price: "93,420.00", amount: "0.3000", filled: "0.3000", status: "FILLED", time: "07:42:18" },
    { id: "h2", pair: "ETH / VUSD", side: "SELL", price: "3,450.00", amount: "2.000", filled: "0.000", status: "CANCELLED", time: "07:15:09" },
    { id: "h3", pair: "SOL / VUSD", side: "BUY", price: "212.10", amount: "20.00", filled: "20.00", status: "FILLED", time: "06:51:44" },
    { id: "h4", pair: "BTC / VUSD", side: "SELL", price: "94,010.00", amount: "0.1000", filled: "0.1000", status: "FILLED", time: "06:20:02" },
  ],
  STANDARD: [
    { id: "hs1", pair: "BTC / USDT", side: "BUY", price: "92,980.00", amount: "0.1200", filled: "0.1200", status: "FILLED", time: "06:58:33" },
    { id: "hs2", pair: "ETH / USDT", side: "BUY", price: "3,355.00", amount: "1.000", filled: "1.000", status: "FILLED", time: "06:31:10" },
  ],
};

export interface MockUserFill {
  id: string;
  time: string;
  pair: string;
  side: "BUY" | "SELL";
  price: string;
  qty: string;
  fee: string;
}

export const MOCK_USER_FILLS: Record<PreviewMode, MockUserFill[]> = {
  DEMO: [
    { id: "f1", time: "08:05:02", pair: "BTC / VUSD", side: "SELL", price: "95,100.00", qty: "0.0500", fee: "4.75 VUSD" },
    { id: "f2", time: "07:42:18", pair: "BTC / VUSD", side: "BUY", price: "93,420.00", qty: "0.3000", fee: "28.02 VUSD" },
    { id: "f3", time: "06:51:44", pair: "SOL / VUSD", side: "BUY", price: "212.10", qty: "20.00", fee: "4.24 VUSD" },
    { id: "f4", time: "06:20:02", pair: "BTC / VUSD", side: "SELL", price: "94,010.00", qty: "0.1000", fee: "9.40 VUSD" },
  ],
  STANDARD: [
    { id: "fs1", time: "06:58:33", pair: "BTC / USDT", side: "BUY", price: "92,980.00", qty: "0.1200", fee: "11.15 USDT" },
    { id: "fs2", time: "06:31:10", pair: "ETH / USDT", side: "BUY", price: "3,355.00", qty: "1.000", fee: "3.35 USDT" },
  ],
};

export const MOCK_BALANCES: Record<
  PreviewMode,
  { quoteSymbol: "VUSD" | "USDT"; quoteAvailable: string; baseAvailable: string; totalLabel: string }
> = {
  DEMO: { quoteSymbol: "VUSD", quoteAvailable: "100000.00", baseAvailable: "0.6420", totalLabel: "$100,000.00" },
  STANDARD: { quoteSymbol: "USDT", quoteAvailable: "14250.00", baseAvailable: "0.2150", totalLabel: "$14,250.00" },
};

export type MockTimeframe = "1m" | "5m" | "15m" | "1h" | "4h" | "1d";

const TF_SECONDS: Record<MockTimeframe, number> = {
  "1m": 60,
  "5m": 300,
  "15m": 900,
  "1h": 3600,
  "4h": 14400,
  "1d": 86400,
};

const TF_SEED: Record<MockTimeframe, number> = { "1m": 1, "5m": 2, "15m": 3, "1h": 4, "4h": 5, "1d": 6 };

/** Deterministic OHLCV. Chart libraries need JS numbers; display values elsewhere use Decimal. */
export function buildMockCandles(
  timeframe: MockTimeframe,
  upVolColor: string,
  downVolColor: string,
  market: MockMarketPair,
  lastClose: number,
): { candles: CandlestickData<UTCTimestamp>[]; volumes: HistogramData<UTCTimestamp>[] } {
  const step = TF_SECONDS[timeframe];
  const seed = TF_SEED[timeframe];
  const baseEpoch = 1766448000;
  const count = 120;
  const factor = new Decimal(market.price).div("94280.5").toNumber();
  const dec = market.tickDecimals;
  const round = (v: number) => Number(v.toFixed(dec));

  const candles: CandlestickData<UTCTimestamp>[] = [];
  const volumes: HistogramData<UTCTimestamp>[] = [];
  let prevClose = 91400;

  for (let i = 0; i < count; i++) {
    const time = (baseEpoch - (count - 1 - i) * step) as UTCTimestamp;
    const wave =
      Math.sin((i + seed * 3) * 0.22) * 185 +
      Math.cos((i + seed) * 0.61) * 110 +
      Math.sin(i * 1.17 + seed) * 55;
    const open = prevClose;
    const isLast = i === count - 1;
    const closeRaw = open + 24 + wave * 0.48;
    const wickUp = Math.abs(Math.sin(i * 0.91 + seed)) * 130 + 28;
    const wickDown = Math.abs(Math.cos(i * 0.77 + seed)) * 125 + 24;
    const o = round(open * factor);
    const c = isLast ? round(lastClose) : round(closeRaw * factor);
    const h = round(Math.max(o, c) + wickUp * factor);
    const l = round(Math.min(o, c) - wickDown * factor);
    const vol = Number((18 + Math.abs(Math.sin(i * 0.53 + seed)) * 64 + Math.abs(closeRaw - open) * 0.12).toFixed(2));

    candles.push({ time, open: o, high: h, low: l, close: c });
    volumes.push({ time, value: vol, color: c >= o ? upVolColor : downVolColor });
    prevClose = closeRaw;
  }

  return { candles, volumes };
}

export function buildSparkline(m: MockMarketPair, points = 28): number[] {
  const trend = new Decimal(m.changePct24h).gte(0) ? 1 : -1;
  const seed = m.base.charCodeAt(0) % 7;
  const out: number[] = [];
  for (let i = 0; i < points; i++) {
    out.push(50 + trend * i * 1.2 + Math.sin(i * 0.7 + seed) * 6 + Math.cos(i * 1.9 + seed) * 3);
  }
  return out;
}

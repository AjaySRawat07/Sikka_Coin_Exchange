import { Decimal } from "decimal.js";

export interface OhlcInput {
  high: string;
  low: string;
  close: string;
}

export interface TechnicalSignalsSummary {
  candleCount: number;
  lastClose: string | null;
  ema9: string | null;
  ema21: string | null;
  trendBias: "BULLISH" | "BEARISH" | "NEUTRAL";
  rsi14: string | null;
  rsiRegime: "OVERBOUGHT" | "OVERSOLD" | "NEUTRAL";
  atr14: string | null;
}

export function computeEma(
  closes: string[],
  period: number,
  decimals = 4,
): string | null {
  if (period <= 0 || closes.length < period) {
    return null;
  }

  const values = closes.map((c) => new Decimal(c));
  let sum = new Decimal(0);
  for (let i = 0; i < period; i += 1) {
    sum = sum.plus(values[i]!);
  }

  let ema = sum.div(period);
  const k = new Decimal(2).div(period + 1);
  const oneMinusK = new Decimal(1).minus(k);

  for (let i = period; i < values.length; i += 1) {
    ema = values[i]!.mul(k).plus(ema.mul(oneMinusK));
  }

  return ema.toFixed(decimals);
}

export function computeRsi(closes: string[], period = 14): string | null {
  if (period <= 0 || closes.length < period + 1) {
    return null;
  }

  const values = closes.map((c) => new Decimal(c));
  let gainSum = new Decimal(0);
  let lossSum = new Decimal(0);

  for (let i = 1; i <= period; i += 1) {
    const delta = values[i]!.minus(values[i - 1]!);
    if (delta.gt(0)) {
      gainSum = gainSum.plus(delta);
    } else if (delta.lt(0)) {
      lossSum = lossSum.plus(delta.abs());
    }
  }

  let avgGain = gainSum.div(period);
  let avgLoss = lossSum.div(period);
  const smoothFactor = period - 1;

  for (let i = period + 1; i < values.length; i += 1) {
    const delta = values[i]!.minus(values[i - 1]!);
    const gain = delta.gt(0) ? delta : new Decimal(0);
    const loss = delta.lt(0) ? delta.abs() : new Decimal(0);

    avgGain = avgGain.mul(smoothFactor).plus(gain).div(period);
    avgLoss = avgLoss.mul(smoothFactor).plus(loss).div(period);
  }

  if (avgLoss.eq(0)) {
    return avgGain.eq(0) ? "50.00" : "100.00";
  }

  const rs = avgGain.div(avgLoss);
  const rsi = new Decimal(100).minus(new Decimal(100).div(new Decimal(1).plus(rs)));
  return rsi.toFixed(2);
}

export function computeAtr(
  candles: OhlcInput[],
  period = 14,
  decimals = 4,
): string | null {
  if (period <= 0 || candles.length < period + 1) {
    return null;
  }

  const trueRanges: Decimal[] = [];
  for (let i = 1; i < candles.length; i += 1) {
    const cur = candles[i]!;
    const prevClose = new Decimal(candles[i - 1]!.close);
    const high = new Decimal(cur.high);
    const low = new Decimal(cur.low);

    const hl = high.minus(low);
    const hpc = high.minus(prevClose).abs();
    const lpc = low.minus(prevClose).abs();
    trueRanges.push(Decimal.max(hl, hpc, lpc));
  }

  let trSum = new Decimal(0);
  for (let i = 0; i < period; i += 1) {
    trSum = trSum.plus(trueRanges[i]!);
  }

  let atr = trSum.div(period);
  const smoothFactor = period - 1;
  for (let i = period; i < trueRanges.length; i += 1) {
    atr = atr.mul(smoothFactor).plus(trueRanges[i]!).div(period);
  }

  return atr.toFixed(decimals);
}

export function computeTechnicalSummary(
  candles: OhlcInput[],
  priceDecimals = 2,
): TechnicalSignalsSummary {
  const closes = candles.map((c) => c.close);
  const lastClose = closes.length > 0 ? closes[closes.length - 1]! : null;
  const ema9 = computeEma(closes, 9, priceDecimals);
  const ema21 = computeEma(closes, 21, priceDecimals);
  const rsi14 = computeRsi(closes, 14);
  const atr14 = computeAtr(candles, 14, priceDecimals);

  let trendBias: TechnicalSignalsSummary["trendBias"] = "NEUTRAL";
  if (ema9 && ema21) {
    const cmp = new Decimal(ema9).cmp(new Decimal(ema21));
    trendBias = cmp > 0 ? "BULLISH" : cmp < 0 ? "BEARISH" : "NEUTRAL";
  }

  let rsiRegime: TechnicalSignalsSummary["rsiRegime"] = "NEUTRAL";
  if (rsi14) {
    const r = new Decimal(rsi14);
    if (r.gte(70)) rsiRegime = "OVERBOUGHT";
    else if (r.lte(30)) rsiRegime = "OVERSOLD";
  }

  return {
    candleCount: candles.length,
    lastClose,
    ema9,
    ema21,
    trendBias,
    rsi14,
    rsiRegime,
    atr14,
  };
}

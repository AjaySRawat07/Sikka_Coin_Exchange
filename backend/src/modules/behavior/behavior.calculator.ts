import { Decimal } from "decimal.js";

/**
 * Pure TypeScript post-trade behavior analytics calculator.
 * ZERO Prisma, Express, or Redis imports; 100% Decimal arithmetic.
 */

export type BehaviorScope = "DEMO" | "STANDARD";

export interface BehaviorFillInput {
  id: string;
  marketSymbol: string;
  side: "BUY" | "SELL";
  role: "MAKER" | "TAKER";
  price: string;
  quantity: string;
  quoteAmount: string;
  userFee: string;
  executedAt: Date | string;
  sequence: string | bigint;
}

export interface BehaviorOrderInput {
  id: string;
  marketSymbol: string;
  side: "BUY" | "SELL";
  price: string;
  quantity: string;
  createdAt: Date | string;
}

export interface BehaviorProfile {
  scope: BehaviorScope;
  totalFills: number;
  closedRoundTrips: number;
  hasEnoughData: boolean;
  minimumRequired: 30;
  totalVolumeQuote: string;
  totalFeesQuote: string;
  feeDragPct: string | null;
  makerFills: number;
  takerFills: number;
  takerSharePct: string | null;
  winCount: number;
  lossCount: number;
  winRatePct: string | null;
  avgWinQuote: string | null;
  avgLossQuote: string | null;
  avgOrderSizeAfterLoss: string | null;
  avgOrderSizeAfterGain: string | null;
  postLossSizingRatio: string | null;
  lastTradeSequence: string;
}

interface PositionTracker {
  qty: Decimal;
  costBasisQuote: Decimal;
}

const MINIMUM_COACH_ROUND_TRIPS = 30 as const;

function toSeqBigInt(seq: string | bigint): bigint {
  return typeof seq === "bigint" ? seq : BigInt(seq);
}

function meanDecimal(items: Decimal[]): Decimal | null {
  if (items.length === 0) return null;
  const total = items.reduce((acc, v) => acc.plus(v), new Decimal(0));
  return total.div(items.length);
}

export function calculateBehaviorProfile(params: {
  scope: BehaviorScope;
  trades: BehaviorFillInput[];
  orders?: BehaviorOrderInput[];
}): BehaviorProfile {
  const sorted = [...params.trades].sort((a, b) => {
    const sa = toSeqBigInt(a.sequence);
    const sb = toSeqBigInt(b.sequence);
    return sa < sb ? -1 : sa > sb ? 1 : 0;
  });

  const positions = new Map<string, PositionTracker>();
  let totalVolume = new Decimal(0);
  let totalFees = new Decimal(0);
  let makerFills = 0;
  let takerFills = 0;
  let closedRoundTrips = 0;
  let winCount = 0;
  let lossCount = 0;
  let winQuoteSum = new Decimal(0);
  let lossQuoteSum = new Decimal(0);

  let lastRoundTripOutcome: "GAIN" | "LOSS" | null = null;
  const sizesAfterLoss: Decimal[] = [];
  const sizesAfterGain: Decimal[] = [];

  for (const fill of sorted) {
    const qty = new Decimal(fill.quantity);
    const quoteAmt = new Decimal(fill.quoteAmount);
    const fee = new Decimal(fill.userFee);

    if (qty.lte(0) || quoteAmt.lt(0)) {
      continue;
    }

    // Track subsequent order sizing conditioned on prior closed round-trip outcome
    if (lastRoundTripOutcome === "LOSS") {
      sizesAfterLoss.push(quoteAmt);
    } else if (lastRoundTripOutcome === "GAIN") {
      sizesAfterGain.push(quoteAmt);
    }

    totalVolume = totalVolume.plus(quoteAmt);
    totalFees = totalFees.plus(fee);

    if (fill.role === "MAKER") {
      makerFills += 1;
    } else {
      takerFills += 1;
    }

    const sym = fill.marketSymbol.toUpperCase();
    const pos = positions.get(sym) ?? {
      qty: new Decimal(0),
      costBasisQuote: new Decimal(0),
    };

    if (fill.side === "BUY") {
      pos.qty = pos.qty.plus(qty);
      pos.costBasisQuote = pos.costBasisQuote.plus(quoteAmt).plus(fee);
      positions.set(sym, pos);
    } else if (pos.qty.gt(0)) {
      const closedQty = Decimal.min(qty, pos.qty);
      const avgUnitCost = pos.costBasisQuote.div(pos.qty);
      const closedCost = avgUnitCost.mul(closedQty);
      const proportionalNetProceeds = quoteAmt
        .minus(fee)
        .mul(closedQty.div(qty));
      const realizedPnl = proportionalNetProceeds.minus(closedCost);

      const nextQty = pos.qty.minus(closedQty);
      pos.qty = nextQty;
      pos.costBasisQuote = nextQty.eq(0)
        ? new Decimal(0)
        : Decimal.max(0, pos.costBasisQuote.minus(closedCost));
      positions.set(sym, pos);

      closedRoundTrips += 1;
      if (realizedPnl.gt(0)) {
        winCount += 1;
        winQuoteSum = winQuoteSum.plus(realizedPnl);
        lastRoundTripOutcome = "GAIN";
      } else if (realizedPnl.lt(0)) {
        lossCount += 1;
        lossQuoteSum = lossQuoteSum.plus(realizedPnl.abs());
        lastRoundTripOutcome = "LOSS";
      }
    }
  }

  const totalFills = makerFills + takerFills;
  const lastSeq =
    sorted.length > 0
      ? toSeqBigInt(sorted[sorted.length - 1]!.sequence).toString()
      : "0";

  const avgAfterLossDec = meanDecimal(sizesAfterLoss);
  const avgAfterGainDec = meanDecimal(sizesAfterGain);
  const postLossSizingRatio =
    avgAfterLossDec && avgAfterGainDec && avgAfterGainDec.gt(0)
      ? avgAfterLossDec.div(avgAfterGainDec).toFixed(2)
      : null;

  return {
    scope: params.scope,
    totalFills,
    closedRoundTrips,
    hasEnoughData: closedRoundTrips >= MINIMUM_COACH_ROUND_TRIPS,
    minimumRequired: MINIMUM_COACH_ROUND_TRIPS,
    totalVolumeQuote: totalVolume.toFixed(2),
    totalFeesQuote: totalFees.toFixed(4),
    feeDragPct: totalVolume.gt(0)
      ? totalFees.div(totalVolume).mul(100).toFixed(3)
      : null,
    makerFills,
    takerFills,
    takerSharePct:
      totalFills > 0
        ? new Decimal(takerFills).div(totalFills).mul(100).toFixed(1)
        : null,
    winCount,
    lossCount,
    winRatePct:
      closedRoundTrips > 0
        ? new Decimal(winCount).div(closedRoundTrips).mul(100).toFixed(1)
        : null,
    avgWinQuote: winCount > 0 ? winQuoteSum.div(winCount).toFixed(2) : null,
    avgLossQuote: lossCount > 0 ? lossQuoteSum.div(lossCount).toFixed(2) : null,
    avgOrderSizeAfterLoss: avgAfterLossDec ? avgAfterLossDec.toFixed(2) : null,
    avgOrderSizeAfterGain: avgAfterGainDec ? avgAfterGainDec.toFixed(2) : null,
    postLossSizingRatio,
    lastTradeSequence: lastSeq,
  };
}

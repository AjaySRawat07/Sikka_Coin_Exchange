import Decimal from "decimal.js";
import type { MarketDTO } from "@/types/market";
import type { OrderSide } from "@/types/order";

Decimal.set({ precision: 40, rounding: Decimal.ROUND_DOWN });

const PLAIN_DECIMAL_REGEX = /^\d{1,18}(\.\d{1,18})?$/;

export function sanitizeDecimalInput(raw: string): string {
  const cleaned = raw.replace(/[,\s]/g, "");
  if (cleaned === ".") return "0.";
  if (cleaned.startsWith(".")) return `0${cleaned}`;
  // Allow only digits and at most one decimal point while typing
  const parts = cleaned.split(".");
  if (parts.length === 1) {
    return parts[0]!.replace(/[^\d]/g, "").slice(0, 18);
  }
  const intPart = (parts[0] || "0").replace(/[^\d]/g, "").slice(0, 18);
  const fracPart = parts.slice(1).join("").replace(/[^\d]/g, "").slice(0, 18);
  return `${intPart}.${fracPart}`;
}

export function toDecimal(value: Decimal.Value | null | undefined): Decimal | null {
  if (value === null || value === undefined || value === "") {
    return null;
  }

  try {
    const parsed = new Decimal(value);
    return parsed.isFinite() ? parsed : null;
  } catch {
    return null;
  }
}

export function stepDecimals(stepValue: string): number {
  const step = toDecimal(stepValue);
  if (!step || step.gte(1)) {
    return step && step.eq(1) ? 0 : 2;
  }

  const fixed = step.toFixed();
  const dotIdx = fixed.indexOf(".");
  if (dotIdx === -1) {
    return 0;
  }
  return fixed.slice(dotIdx + 1).replace(/0+$/, "").length;
}

export function formatDecimal(
  value: Decimal.Value | null | undefined,
  decimals: number = 2,
  fallback: string = "0.00",
): string {
  const parsed = toDecimal(value);
  if (!parsed) {
    return fallback;
  }
  return parsed.toFixed(Math.max(0, decimals));
}

export function formatGroupedDecimal(
  value: Decimal.Value | null | undefined,
  decimals: number = 2,
  fallback: string = "--",
): string {
  const parsed = toDecimal(value);
  if (!parsed) {
    return fallback;
  }

  const fixed = parsed.toFixed(Math.max(0, decimals));
  const [integerPart = "0", fractionPart] = fixed.split(".");
  const groupedInteger = integerPart.replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  return fractionPart !== undefined ? `${groupedInteger}.${fractionPart}` : groupedInteger;
}

export function floorToStep(value: Decimal.Value, stepSize: string): Decimal {
  const amount = toDecimal(value);
  const step = toDecimal(stepSize);
  if (!amount || !step || step.lte(0) || amount.lte(0)) {
    return new Decimal(0);
  }
  return amount.div(step).floor().mul(step);
}

export function isMultipleOfStep(value: Decimal.Value, stepSize: string): boolean {
  const amount = toDecimal(value);
  const step = toDecimal(stepSize);
  if (!amount || !step || step.lte(0)) {
    return false;
  }
  return amount.mod(step).isZero();
}

export interface OrderPreviewResult {
  notional: Decimal;
  estimatedFee: Decimal;
  requiredLock: Decimal;
  valid: boolean;
}

export function computeOrderPreview(params: {
  side: OrderSide;
  price: string;
  quantity: string;
  takerFeeRate: string;
  quotePrecision?: number;
}): OrderPreviewResult {
  const price = toDecimal(params.price);
  const quantity = toDecimal(params.quantity);
  const feeRate = toDecimal(params.takerFeeRate) ?? new Decimal(0);

  if (!price || !quantity || price.lte(0) || quantity.lte(0)) {
    return {
      notional: new Decimal(0),
      estimatedFee: new Decimal(0),
      requiredLock: new Decimal(0),
      valid: false,
    };
  }

  const notional = price.mul(quantity);
  const estimatedFee = notional.mul(feeRate);
  const requiredLock =
    params.side === "BUY"
      ? params.quotePrecision !== undefined
        ? notional
            .mul(new Decimal(1).plus(feeRate))
            .toDecimalPlaces(params.quotePrecision, Decimal.ROUND_UP)
        : notional.plus(estimatedFee)
      : quantity;

  return {
    notional,
    estimatedFee,
    requiredLock,
    valid: true,
  };
}

export function computePercentageQuantity(params: {
  side: OrderSide;
  percentage: number;
  price: string;
  availableBalance: string;
  market: Pick<MarketDTO, "fees" | "filters">;
}): string {
  const pct = new Decimal(params.percentage).div(100);
  const available = toDecimal(params.availableBalance);
  const stepSize = params.market.filters.lotSize.stepSize;

  if (!available || available.lte(0) || pct.lte(0)) {
    return "0";
  }

  if (params.side === "SELL") {
    const rawQty = available.mul(pct);
    const floored = floorToStep(rawQty, stepSize);
    return floored.toFixed(stepDecimals(stepSize));
  }

  const price = toDecimal(params.price);
  const takerFeeRate = toDecimal(params.market.fees.takerFeeRate) ?? new Decimal(0);
  if (!price || price.lte(0)) {
    return "0";
  }

  // Required BUY lock is price * qty * (1 + takerFeeRate)
  const budget = available.mul(pct);
  const maxRawQty = budget.div(price.mul(new Decimal(1).plus(takerFeeRate)));
  const floored = floorToStep(maxRawQty, stepSize);
  return floored.toFixed(stepDecimals(stepSize));
}

export function validateOrderInput(
  market: MarketDTO,
  priceStr: string,
  quantityStr: string,
): string | null {
  if (market.status !== "TRADING") {
    return `Market is ${market.status} — new orders are paused`;
  }

  const trimmedPrice = priceStr.trim();
  const price = toDecimal(trimmedPrice);
  if (!price || price.lte(0) || !PLAIN_DECIMAL_REGEX.test(trimmedPrice)) {
    return "Enter a valid positive decimal price";
  }

  const tickSize = market.filters.priceFilter.tickSize;
  if (!isMultipleOfStep(price, tickSize)) {
    return `Price must align with tick size ${tickSize}`;
  }

  const trimmedQty = quantityStr.trim();
  const quantity = toDecimal(trimmedQty);
  if (!quantity || quantity.lte(0) || !PLAIN_DECIMAL_REGEX.test(trimmedQty)) {
    return "Enter a valid positive decimal amount";
  }

  const minQty = toDecimal(market.filters.lotSize.minQty);
  if (minQty && quantity.lt(minQty)) {
    return `Quantity must be at least ${market.filters.lotSize.minQty} ${market.baseAsset.symbol}`;
  }

  const stepSize = market.filters.lotSize.stepSize;
  if (!isMultipleOfStep(quantity, stepSize)) {
    return `Quantity must align with step size ${stepSize}`;
  }

  const minNotional = toDecimal(market.filters.notional.minNotional);
  if (minNotional && price.mul(quantity).lt(minNotional)) {
    return `Order value must be at least ${market.filters.notional.minNotional} ${market.quoteAsset.symbol}`;
  }

  return null;
}

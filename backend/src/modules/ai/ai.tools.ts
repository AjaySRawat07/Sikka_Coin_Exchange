import { OrderSide, OrderStatus, Prisma, WalletScope } from "@prisma/client";
import { Decimal } from "decimal.js";
import { binanceOracle, type CandleInterval } from "../market-data/binance-oracle.client.js";
import { marketRepository } from "../market/market.repository.js";
import { marketService } from "../market/market.service.js";
import { validateOrderAgainstMarket } from "../market/market.validator.js";
import { bookRegistry } from "../matching/book-registry.js";
import { computeRequiredLock } from "../order/order-lock.utils.js";
import { orderRepository } from "../order/order.repository.js";
import { walletService } from "../wallet/wallet.service.js";
import { computeTechnicalSummary, type TechnicalSignalsSummary } from "./ai.indicators.js";

/**
 * STRICT READ-ONLY CONTRACT:
 * This module NEVER imports OrderService.placeLimitOrder, OrderService.cancelOrder,
 * DepositService, WithdrawalService, or any database write path.
 */

export interface GuestSnapshotInput {
  balances: Record<string, { available: string; locked: string }>;
  openOrdersCount: number;
}

export interface MarketSnapshotToolResult {
  symbol: string;
  scope: "STANDARD" | "DEMO";
  status: string;
  midPrice: string | null;
  bestBid: string | null;
  bestAsk: string | null;
  spreadBps: string | null;
  change24hPct: string | null;
  isStale: boolean;
  top10BidBaseDepth: string;
  top10AskBaseDepth: string;
  depthImbalancePct: string;
  filters: {
    tickSize: string;
    stepSize: string;
    minQty: string;
    minNotional: string;
    takerFeePct: string;
  };
}

export interface AccountContextToolResult {
  mode: "GUEST_DUMMY" | "DEMO" | "STANDARD";
  balances: Array<{ symbol: string; available: string; locked: string }>;
  openOrders: Array<{
    marketSymbol: string;
    side: string;
    price: string;
    quantity: string;
    filledQuantity: string;
  }>;
  openOrdersCount: number;
}

export interface OrderIdeaValidationResult {
  valid: boolean;
  code: string;
  reason: string;
  symbol: string;
  side: "BUY" | "SELL";
  price: string;
  quantity: string;
  notionalQuote?: string;
  estimatedFeeQuote?: string;
  requiredLock?: string;
  lockedAsset?: string;
  availableBalance?: string;
}

function countStepDecimals(step: Prisma.Decimal): number {
  const s = step.toFixed();
  if (!s.includes(".")) return 0;
  return s.replace(/0+$/, "").split(".")[1]?.length ?? 0;
}

export async function getMarketSnapshotTool(
  rawSymbol: string,
): Promise<MarketSnapshotToolResult | null> {
  const symbol = rawSymbol.trim().toUpperCase();
  const market = await marketRepository.findBySymbol(symbol);
  if (!market) {
    return null;
  }

  const ticker = market.externalSymbol
    ? binanceOracle.getTicker(market.externalSymbol)
    : null;
  const book = bookRegistry.getSnapshot(market.id, 10);

  let bidDepth = new Decimal(0);
  for (const [, qty] of book.bids) {
    bidDepth = bidDepth.plus(new Decimal(qty));
  }

  let askDepth = new Decimal(0);
  for (const [, qty] of book.asks) {
    askDepth = askDepth.plus(new Decimal(qty));
  }

  const totalDepth = bidDepth.plus(askDepth);
  const imbalancePct = totalDepth.gt(0)
    ? bidDepth.minus(askDepth).div(totalDepth).mul(100).toFixed(1)
    : "0.0";

  return {
    symbol: market.symbol,
    scope: (market.scope ?? WalletScope.STANDARD) as "STANDARD" | "DEMO",
    status: market.status,
    midPrice: ticker ? ticker.midPrice.toFixed() : null,
    bestBid: book.bids[0]?.[0] ?? (ticker ? ticker.bestBid.toFixed() : null),
    bestAsk: book.asks[0]?.[0] ?? (ticker ? ticker.bestAsk.toFixed() : null),
    spreadBps: ticker ? ticker.spreadBps.toFixed(2) : null,
    change24hPct: ticker?.priceChangePercent24h
      ? ticker.priceChangePercent24h.toFixed(2)
      : null,
    isStale: ticker ? ticker.isStale : true,
    top10BidBaseDepth: bidDepth.toFixed(4),
    top10AskBaseDepth: askDepth.toFixed(4),
    depthImbalancePct: imbalancePct,
    filters: {
      tickSize: market.tickSize.toFixed(),
      stepSize: market.stepSize.toFixed(),
      minQty: market.minQty.toFixed(),
      minNotional: market.minNotional.toFixed(),
      takerFeePct: market.takerFeeRate.mul(100).toFixed(2),
    },
  };
}

export async function getTechnicalSignalsTool(
  rawSymbol: string,
  interval: CandleInterval = "15m",
): Promise<TechnicalSignalsSummary | null> {
  const symbol = rawSymbol.trim().toUpperCase();
  const market = await marketRepository.findBySymbol(symbol);
  if (!market) {
    return null;
  }

  try {
    const klines = await marketService.getMarketKlines(symbol, interval, 60);
    const priceDecimals = countStepDecimals(market.tickSize);
    return computeTechnicalSummary(klines.candles, priceDecimals);
  } catch {
    return null;
  }
}

export async function getAccountContextTool(params: {
  scope: "DEMO" | "STANDARD";
  userId?: string;
  guestSnapshot?: GuestSnapshotInput;
}): Promise<AccountContextToolResult> {
  const { scope, userId, guestSnapshot } = params;

  if (!userId) {
    const entries = Object.entries(guestSnapshot?.balances ?? {})
      .filter(([, b]) => {
        const av = new Decimal(b.available || "0");
        const lk = new Decimal(b.locked || "0");
        return av.gt(0) || lk.gt(0);
      })
      .map(([symbol, b]) => ({
        symbol,
        available: b.available,
        locked: b.locked,
      }));

    return {
      mode: "GUEST_DUMMY",
      balances:
        entries.length > 0
          ? entries
          : [{ symbol: "VUSD", available: "100000.00", locked: "0.00" }],
      openOrders: [],
      openOrdersCount: guestSnapshot?.openOrdersCount ?? 0,
    };
  }

  const walletScope = scope === "DEMO" ? WalletScope.DEMO : WalletScope.STANDARD;
  const [allWallets, orders] = await Promise.all([
    walletService.getUserWallets(userId),
    orderRepository.findAllByUserId(userId, {
      statuses: [OrderStatus.OPEN, OrderStatus.PARTIALLY_FILLED],
    }),
  ]);

  const wallets = allWallets.filter(
    (w) => (w.scope ?? WalletScope.STANDARD) === walletScope,
  );
  const scopedOrders = orders.filter(
    (o) => (o.market.scope ?? WalletScope.STANDARD) === walletScope,
  );

  return {
    mode: scope,
    balances: wallets.map((w) => ({
      symbol: w.asset.symbol,
      available: w.available.toFixed(w.asset.precision),
      locked: w.locked.toFixed(w.asset.precision),
    })),
    openOrders: scopedOrders.slice(0, 10).map((o) => ({
      marketSymbol: o.market.symbol,
      side: o.side,
      price: o.price.toFixed(),
      quantity: o.quantity.toFixed(),
      filledQuantity: o.filledQuantity.toFixed(),
    })),
    openOrdersCount: scopedOrders.length,
  };
}

export async function validateOrderIdeaTool(params: {
  symbol: string;
  side: "BUY" | "SELL";
  price: string;
  quantity: string;
  userId?: string;
  guestAvailable?: string;
}): Promise<OrderIdeaValidationResult> {
  const symbol = params.symbol.trim().toUpperCase();
  const side = params.side === "SELL" ? OrderSide.SELL : OrderSide.BUY;
  const market = await orderRepository.findMarketBySymbol(symbol);

  if (!market) {
    return {
      valid: false,
      code: "MARKET_NOT_FOUND",
      reason: `Market ${symbol} does not exist.`,
      symbol,
      side,
      price: params.price,
      quantity: params.quantity,
    };
  }

  let priceDec: Prisma.Decimal;
  let qtyDec: Prisma.Decimal;
  try {
    priceDec = new Prisma.Decimal(params.price.trim());
    qtyDec = new Prisma.Decimal(params.quantity.trim());
  } catch {
    return {
      valid: false,
      code: "INVALID_DECIMAL",
      reason: "Enter positive decimal values for price and amount.",
      symbol,
      side,
      price: params.price,
      quantity: params.quantity,
    };
  }

  if (!priceDec.isFinite() || priceDec.lte(0) || !qtyDec.isFinite() || qtyDec.lte(0)) {
    return {
      valid: false,
      code: "NON_POSITIVE_INPUT",
      reason: "Both price and amount must be strictly greater than zero.",
      symbol,
      side,
      price: params.price,
      quantity: params.quantity,
    };
  }

  const filterCheck = validateOrderAgainstMarket(market, {
    price: priceDec,
    quantity: qtyDec,
  });

  const notional = priceDec.mul(qtyDec);
  const quotePrec = market.quoteAsset.precision;
  const estFee = notional
    .mul(market.takerFeeRate)
    .toDecimalPlaces(quotePrec, Prisma.Decimal.ROUND_DOWN);
  const { lockedAssetId, lockedAssetSymbol, requiredLock } = computeRequiredLock(
    market,
    side,
    priceDec,
    qtyDec,
  );

  let availableDec: Prisma.Decimal | null = null;
  if (params.userId) {
    const wallet = await orderRepository.findWalletByUserAndAsset(
      params.userId,
      lockedAssetId,
      market.scope ?? WalletScope.STANDARD,
    );
    availableDec = wallet?.available ?? new Prisma.Decimal(0);
  } else if (params.guestAvailable !== undefined) {
    try {
      availableDec = new Prisma.Decimal(params.guestAvailable);
    } catch {
      availableDec = null;
    }
  }

  if (!filterCheck.valid) {
    return {
      valid: false,
      code: filterCheck.code,
      reason: filterCheck.message,
      symbol,
      side,
      price: priceDec.toFixed(),
      quantity: qtyDec.toFixed(),
      notionalQuote: notional.toFixed(quotePrec),
      estimatedFeeQuote: estFee.toFixed(quotePrec),
      requiredLock: requiredLock.toFixed(),
      lockedAsset: lockedAssetSymbol,
      ...(availableDec !== null ? { availableBalance: availableDec.toFixed() } : {}),
    };
  }

  if (availableDec !== null && availableDec.lt(requiredLock)) {
    return {
      valid: false,
      code: "INSUFFICIENT_BALANCE",
      reason: `Requires ${requiredLock.toFixed()} ${lockedAssetSymbol}, but available balance is ${availableDec.toFixed()} ${lockedAssetSymbol}.`,
      symbol,
      side,
      price: priceDec.toFixed(),
      quantity: qtyDec.toFixed(),
      notionalQuote: notional.toFixed(quotePrec),
      estimatedFeeQuote: estFee.toFixed(quotePrec),
      requiredLock: requiredLock.toFixed(),
      lockedAsset: lockedAssetSymbol,
      availableBalance: availableDec.toFixed(),
    };
  }

  return {
    valid: true,
    code: "VALID_ORDER_IDEA",
    reason: `Passes all ${symbol} tick, lot-size, min-notional, and balance checks.`,
    symbol,
    side,
    price: priceDec.toFixed(),
    quantity: qtyDec.toFixed(),
    notionalQuote: notional.toFixed(quotePrec),
    estimatedFeeQuote: estFee.toFixed(quotePrec),
    requiredLock: requiredLock.toFixed(),
    lockedAsset: lockedAssetSymbol,
    ...(availableDec !== null ? { availableBalance: availableDec.toFixed() } : {}),
  };
}

import { create } from "zustand";
import Decimal from "decimal.js";
import { stepDecimals, toDecimal, validateOrderInput } from "@/lib/decimal";
import type { MarketDTO } from "@/types/market";
import type { OrderDTO, OrderSide, UserTradeDTO } from "@/types/order";

const STORAGE_KEY = "sikka_guest_sandbox_v1";
const INITIAL_VUSD = "100000.00";
const SUPPORTED_ASSETS = [
  "VUSD",
  "BTC",
  "ETH",
  "SOL",
  "BNB",
  "XRP",
  "ADA",
  "DOGE",
  "LTC",
] as const;

export interface GuestAssetBalance {
  available: string;
  locked: string;
}

function createInitialBalances(): Record<string, GuestAssetBalance> {
  const map: Record<string, GuestAssetBalance> = {};
  for (const sym of SUPPORTED_ASSETS) {
    map[sym] =
      sym === "VUSD"
        ? { available: INITIAL_VUSD, locked: "0.00" }
        : { available: "0", locked: "0" };
  }
  return map;
}

function formatAssetQty(val: Decimal, symbol: string, precisionHint?: number): string {
  const prec = precisionHint ?? (symbol === "VUSD" ? 2 : 8);
  const fixed = val.toDecimalPlaces(prec, Decimal.ROUND_DOWN);
  return symbol === "VUSD" ? fixed.toFixed(2) : fixed.toFixed();
}

export interface PlaceGuestOrderInput {
  market: MarketDTO;
  side: OrderSide;
  price: string;
  quantity: string;
  bestBid?: string | null;
  bestAsk?: string | null;
}

interface PersistedGuestState {
  balances: Record<string, GuestAssetBalance>;
  orders: OrderDTO[];
  trades: UserTradeDTO[];
  sequence: number;
}

function persistState(data: PersistedGuestState): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
  } catch {
    // Ignore storage quota errors in private browsing
  }
}

function clearPersistedState(): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.removeItem(STORAGE_KEY);
  } catch {
    // Ignore storage access errors
  }
}

export interface GuestSandboxState {
  hydrated: boolean;
  balances: Record<string, GuestAssetBalance>;
  orders: OrderDTO[];
  trades: UserTradeDTO[];
  sequence: number;
  hydrateFromStorage: () => void;
  placeOrder: (input: PlaceGuestOrderInput) => OrderDTO;
  matchRestingOrders: (params: {
    marketSymbol: string;
    bestBid?: string | null;
    bestAsk?: string | null;
    quotePrecision?: number;
    takerFeeRate?: string;
  }) => number;
  cancelOrder: (orderId: string) => OrderDTO;
  resetToDefault: () => void;
  clearOnConnect: () => void;
}

export const useGuestSandboxStore = create<GuestSandboxState>((set, get) => ({
  hydrated: false,
  balances: createInitialBalances(),
  orders: [],
  trades: [],
  sequence: 1,

  hydrateFromStorage: () => {
    if (typeof window === "undefined") return;
    try {
      const raw = window.localStorage.getItem(STORAGE_KEY);
      if (!raw) {
        set({ hydrated: true });
        return;
      }
      const parsed = JSON.parse(raw) as Partial<PersistedGuestState>;
      set({
        hydrated: true,
        balances: {
          ...createInitialBalances(),
          ...(parsed.balances ?? {}),
        },
        orders: Array.isArray(parsed.orders) ? parsed.orders : [],
        trades: Array.isArray(parsed.trades) ? parsed.trades : [],
        sequence: typeof parsed.sequence === "number" ? parsed.sequence : 1,
      });
    } catch {
      set({ hydrated: true });
    }
  },

  placeOrder: ({ market, side, price, quantity, bestBid, bestAsk }) => {
    const filterErr = validateOrderInput(market, price, quantity);
    if (filterErr) {
      throw new Error(filterErr);
    }

    const baseSymbol = market.baseAsset.symbol;
    const quoteSymbol = market.quoteAsset.symbol;
    if (quoteSymbol !== "VUSD") {
      throw new Error("Dummy sandbox supports VUSD pairs only. Connect an account for Spot.");
    }

    const priceDecimals = stepDecimals(market.filters.priceFilter.tickSize);
    const qtyDecimals = stepDecimals(market.filters.lotSize.stepSize);
    const quotePrecision = market.quoteAsset.precision ?? 2;
    const basePrecision = market.baseAsset.precision ?? 8;
    const feeRate = toDecimal(market.fees.takerFeeRate) ?? new Decimal("0.001");

    const limitPrice = new Decimal(price.trim()).toDecimalPlaces(
      priceDecimals,
      Decimal.ROUND_DOWN,
    );
    const qty = new Decimal(quantity.trim()).toDecimalPlaces(
      qtyDecimals,
      Decimal.ROUND_DOWN,
    );

    const state = get();
    const nextBalances = { ...state.balances };
    const ensureAsset = (sym: string): GuestAssetBalance =>
      nextBalances[sym]
        ? { ...nextBalances[sym] }
        : { available: "0", locked: "0" };

    const baseBal = ensureAsset(baseSymbol);
    const quoteBal = ensureAsset(quoteSymbol);

    const requiredLock =
      side === "BUY"
        ? limitPrice
            .mul(qty)
            .mul(new Decimal(1).plus(feeRate))
            .toDecimalPlaces(quotePrecision, Decimal.ROUND_UP)
        : qty;

    const lockedSymbol = side === "BUY" ? quoteSymbol : baseSymbol;
    const lockedPrec = side === "BUY" ? quotePrecision : basePrecision;
    const targetBal = side === "BUY" ? quoteBal : baseBal;
    const availDec = toDecimal(targetBal.available) ?? new Decimal(0);

    if (availDec.lt(requiredLock)) {
      throw new Error(`Insufficient ${lockedSymbol} dummy balance`);
    }

    // Reserve lock first (mirrors real OMS ORDER_LOCK)
    let nextAvail = availDec.minus(requiredLock);
    let nextLocked = (toDecimal(targetBal.locked) ?? new Decimal(0)).plus(requiredLock);

    const askDec = toDecimal(bestAsk);
    const bidDec = toDecimal(bestBid);
    const crossesAsk =
      side === "BUY" && askDec !== null && askDec.gt(0) && limitPrice.gte(askDec);
    const crossesBid =
      side === "SELL" && bidDec !== null && bidDec.gt(0) && limitPrice.lte(bidDec);

    const nowIso = new Date().toISOString();
    const seq = state.sequence;
    const orderId = `guest-ord-${seq}-${Math.random().toString(36).slice(2, 7)}`;

    const nextTrades = [...state.trades];
    let status: OrderDTO["status"] = "OPEN";
    let filledQty = new Decimal(0);
    let remainingLock = requiredLock;

    if (crossesAsk || crossesBid) {
      const execPrice = crossesAsk ? askDec! : bidDec!;
      const quoteAmount = execPrice.mul(qty);
      const fee = quoteAmount
        .mul(feeRate)
        .toDecimalPlaces(quotePrecision, Decimal.ROUND_DOWN);

      status = "FILLED";
      filledQty = qty;
      remainingLock = new Decimal(0);

      if (side === "BUY") {
        // Consume quoteAmount + fee from locked, refund any price-improvement leftover to available
        const totalQuoteSpend = quoteAmount
          .plus(fee)
          .toDecimalPlaces(quotePrecision, Decimal.ROUND_UP);
        const refund = Decimal.max(0, requiredLock.minus(totalQuoteSpend));
        nextLocked = Decimal.max(0, nextLocked.minus(requiredLock));
        nextAvail = nextAvail.plus(refund);
        quoteBal.available = formatAssetQty(nextAvail, quoteSymbol, quotePrecision);
        quoteBal.locked = formatAssetQty(nextLocked, quoteSymbol, quotePrecision);

        const baseAvail = (toDecimal(baseBal.available) ?? new Decimal(0)).plus(qty);
        baseBal.available = formatAssetQty(baseAvail, baseSymbol, basePrecision);
      } else {
        // Consume base qty from locked, credit net VUSD proceeds to available
        nextLocked = Decimal.max(0, nextLocked.minus(requiredLock));
        baseBal.available = formatAssetQty(nextAvail, baseSymbol, basePrecision);
        baseBal.locked = formatAssetQty(nextLocked, baseSymbol, basePrecision);

        const netProceeds = Decimal.max(0, quoteAmount.minus(fee));
        const quoteAvail = (toDecimal(quoteBal.available) ?? new Decimal(0)).plus(
          netProceeds,
        );
        quoteBal.available = formatAssetQty(quoteAvail, quoteSymbol, quotePrecision);
      }

      nextTrades.unshift({
        id: `guest-tr-${seq}`,
        marketSymbol: market.symbol,
        scope: "DEMO",
        orderId,
        side,
        role: "TAKER",
        price: execPrice.toFixed(priceDecimals),
        quantity: qty.toFixed(qtyDecimals),
        quoteAmount: quoteAmount.toFixed(quotePrecision),
        fee: fee.toFixed(quotePrecision),
        sequence: String(seq),
        createdAt: nowIso,
      });
    } else {
      targetBal.available = formatAssetQty(nextAvail, lockedSymbol, lockedPrec);
      targetBal.locked = formatAssetQty(nextLocked, lockedSymbol, lockedPrec);
    }

    nextBalances[baseSymbol] = baseBal;
    nextBalances[quoteSymbol] = quoteBal;

    const createdOrder: OrderDTO = {
      id: orderId,
      userId: "guest-local",
      marketId: market.id,
      marketSymbol: market.symbol,
      marketScope: "DEMO",
      side,
      type: "LIMIT",
      status,
      price: limitPrice.toFixed(priceDecimals),
      quantity: qty.toFixed(qtyDecimals),
      filledQuantity: filledQty.gt(0) ? filledQty.toFixed(qtyDecimals) : "0",
      lockedAsset: {
        id: side === "BUY" ? market.quoteAsset.id : market.baseAsset.id,
        symbol: lockedSymbol,
        name: side === "BUY" ? market.quoteAsset.name : market.baseAsset.name,
        precision: lockedPrec,
      },
      lockedAmount: formatAssetQty(requiredLock, lockedSymbol, lockedPrec),
      remainingLockedAmount: formatAssetQty(remainingLock, lockedSymbol, lockedPrec),
      idempotencyKey: `guest-${seq}`,
      sequence: String(seq),
      cancelledAt: null,
      createdAt: nowIso,
      updatedAt: nowIso,
    };

    const nextOrders = [createdOrder, ...state.orders].slice(0, 100);
    const trimmedTrades = nextTrades.slice(0, 100);
    const nextSeq = seq + 1;

    set({
      balances: nextBalances,
      orders: nextOrders,
      trades: trimmedTrades,
      sequence: nextSeq,
    });
    persistState({
      balances: nextBalances,
      orders: nextOrders,
      trades: trimmedTrades,
      sequence: nextSeq,
    });

    return createdOrder;
  },

  matchRestingOrders: ({
    marketSymbol,
    bestBid,
    bestAsk,
    quotePrecision = 2,
    takerFeeRate = "0.001",
  }) => {
    const state = get();
    const openForSymbol = state.orders.filter(
      (o) => o.marketSymbol === marketSymbol && o.status === "OPEN",
    );
    if (openForSymbol.length === 0) return 0;

    const askDec = toDecimal(bestAsk);
    const bidDec = toDecimal(bestBid);
    if (!askDec && !bidDec) return 0;

    const feeRate = toDecimal(takerFeeRate) ?? new Decimal("0.001");
    const [baseSymbol = "BTC", quoteSymbol = "VUSD"] = marketSymbol.split("_");
    const nextBalances = { ...state.balances };
    const baseBal = nextBalances[baseSymbol]
      ? { ...nextBalances[baseSymbol] }
      : { available: "0", locked: "0" };
    const quoteBal = nextBalances[quoteSymbol]
      ? { ...nextBalances[quoteSymbol] }
      : { available: "0.00", locked: "0.00" };

    let filledCount = 0;
    let nextSeq = state.sequence;
    const nowIso = new Date().toISOString();
    const addedTrades: UserTradeDTO[] = [];

    const nextOrders = state.orders.map((order) => {
      if (order.marketSymbol !== marketSymbol || order.status !== "OPEN") {
        return order;
      }
      const orderPrice = toDecimal(order.price);
      const orderQty = toDecimal(order.quantity);
      const remLock = toDecimal(order.remainingLockedAmount) ?? new Decimal(0);
      if (!orderPrice || !orderQty) return order;

      const crosses =
        order.side === "BUY"
          ? askDec !== null && askDec.gt(0) && orderPrice.gte(askDec)
          : bidDec !== null && bidDec.gt(0) && orderPrice.lte(bidDec);

      if (!crosses) return order;

      const execPrice = order.side === "BUY" ? askDec! : bidDec!;
      const quoteAmount = execPrice.mul(orderQty);
      const fee = quoteAmount
        .mul(feeRate)
        .toDecimalPlaces(quotePrecision, Decimal.ROUND_DOWN);

      if (order.side === "BUY") {
        const spend = quoteAmount
          .plus(fee)
          .toDecimalPlaces(quotePrecision, Decimal.ROUND_UP);
        const refund = Decimal.max(0, remLock.minus(spend));
        quoteBal.locked = formatAssetQty(
          Decimal.max(0, (toDecimal(quoteBal.locked) ?? new Decimal(0)).minus(remLock)),
          quoteSymbol,
          quotePrecision,
        );
        quoteBal.available = formatAssetQty(
          (toDecimal(quoteBal.available) ?? new Decimal(0)).plus(refund),
          quoteSymbol,
          quotePrecision,
        );
        baseBal.available = formatAssetQty(
          (toDecimal(baseBal.available) ?? new Decimal(0)).plus(orderQty),
          baseSymbol,
        );
      } else {
        baseBal.locked = formatAssetQty(
          Decimal.max(0, (toDecimal(baseBal.locked) ?? new Decimal(0)).minus(remLock)),
          baseSymbol,
        );
        const net = Decimal.max(0, quoteAmount.minus(fee));
        quoteBal.available = formatAssetQty(
          (toDecimal(quoteBal.available) ?? new Decimal(0)).plus(net),
          quoteSymbol,
          quotePrecision,
        );
      }

      filledCount += 1;
      const tradeSeq = nextSeq++;
      addedTrades.push({
        id: `guest-tr-${tradeSeq}`,
        marketSymbol,
        scope: "DEMO",
        orderId: order.id,
        side: order.side,
        role: "MAKER",
        price: execPrice.toFixed(quotePrecision),
        quantity: order.quantity,
        quoteAmount: quoteAmount.toFixed(quotePrecision),
        fee: fee.toFixed(quotePrecision),
        sequence: String(tradeSeq),
        createdAt: nowIso,
      });

      return {
        ...order,
        status: "FILLED" as const,
        filledQuantity: order.quantity,
        remainingLockedAmount: "0",
        updatedAt: nowIso,
      };
    });

    if (filledCount === 0) return 0;

    nextBalances[baseSymbol] = baseBal;
    nextBalances[quoteSymbol] = quoteBal;
    const mergedTrades = [...addedTrades, ...state.trades].slice(0, 100);

    set({
      balances: nextBalances,
      orders: nextOrders,
      trades: mergedTrades,
      sequence: nextSeq,
    });
    persistState({
      balances: nextBalances,
      orders: nextOrders,
      trades: mergedTrades,
      sequence: nextSeq,
    });

    return filledCount;
  },

  cancelOrder: (orderId) => {
    const state = get();
    const target = state.orders.find((o) => o.id === orderId);
    if (!target || target.status !== "OPEN") {
      throw new Error("Order is no longer open");
    }

    const sym = target.lockedAsset.symbol;
    const prec = target.lockedAsset.precision;
    const remLock = toDecimal(target.remainingLockedAmount) ?? new Decimal(0);
    const nextBalances = { ...state.balances };
    const cur = nextBalances[sym]
      ? { ...nextBalances[sym] }
      : { available: "0", locked: "0" };

    cur.locked = formatAssetQty(
      Decimal.max(0, (toDecimal(cur.locked) ?? new Decimal(0)).minus(remLock)),
      sym,
      prec,
    );
    cur.available = formatAssetQty(
      (toDecimal(cur.available) ?? new Decimal(0)).plus(remLock),
      sym,
      prec,
    );
    nextBalances[sym] = cur;

    const nowIso = new Date().toISOString();
    const updatedOrder: OrderDTO = {
      ...target,
      status: "CANCELLED",
      remainingLockedAmount: "0",
      cancelledAt: nowIso,
      updatedAt: nowIso,
    };

    const nextOrders = state.orders.map((o) => (o.id === orderId ? updatedOrder : o));
    set({ balances: nextBalances, orders: nextOrders });
    persistState({
      balances: nextBalances,
      orders: nextOrders,
      trades: state.trades,
      sequence: state.sequence,
    });

    return updatedOrder;
  },

  resetToDefault: () => {
    const fresh = {
      balances: createInitialBalances(),
      orders: [] as OrderDTO[],
      trades: [] as UserTradeDTO[],
      sequence: 1,
    };
    set(fresh);
    persistState(fresh);
  },

  clearOnConnect: () => {
    clearPersistedState();
    set({
      balances: createInitialBalances(),
      orders: [],
      trades: [],
      sequence: 1,
    });
  },
}));

"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import Decimal from "decimal.js";
import { ArrowDownLeft, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { cn } from "cn";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { OrderHelperButton } from "@/features/ai/order-helper-button";
import { useAuthStore } from "@/features/auth/auth-store";
import { GuidedCoachPopup, PulseDot } from "@/features/onboarding/pulse-beacon";
import { useMarketStreamStore } from "@/features/orderbook/market-stream-store";
import { usePlaceOrder } from "@/features/orders/use-orders";
import { DepositDialog } from "@/features/wallets/deposit-dialog";
import { useWallets } from "@/features/wallets/use-wallets";
import { useIdempotencyKey } from "@/hooks/use-idempotency-key";
import { formatApiError } from "@/lib/api-client";
import { maskIfHidden, switchPairScope } from "@/lib/asset-meta";
import {
  computeOrderPreview,
  computePercentageQuantity,
  formatDecimal,
  formatGroupedDecimal,
  sanitizeDecimalInput,
  stepDecimals,
  toDecimal,
  validateOrderInput,
} from "@/lib/decimal";
import { useAccountModeStore } from "@/stores/account-mode-store";
import { useGuestSandboxStore } from "@/stores/guest-sandbox-store";
import { useOnboardingStore } from "@/stores/onboarding-store";
import type { OrderDTO, OrderSide } from "@/types/order";

const PERCENT_PRESETS = [25, 50, 75, 100] as const;

export interface OrderDraftSnapshot {
  side: OrderSide;
  price: string;
  quantity: string;
}

function formatExecutionToast(order: OrderDTO, baseSymbol: string): string {
  const action = order.side === "BUY" ? "BUY" : "SELL";
  if (order.status === "FILLED") {
    return `Filled ${action} ${order.quantity} ${baseSymbol} @ ${order.price}`;
  }
  if (order.status === "PARTIALLY_FILLED") {
    return `Partial fill ${action} ${order.filledQuantity}/${order.quantity} ${baseSymbol}`;
  }
  return `Order open: ${action} ${order.quantity} ${baseSymbol} @ ${order.price}`;
}

export function OrderForm({
  symbol,
  price,
  priceSelectionSeq = 0,
  onPriceChange,
  defaultSide = "BUY",
  onOrderSuccess,
  onDraftChange,
}: {
  symbol: string;
  price: string;
  priceSelectionSeq?: number;
  onPriceChange: (nextPrice: string) => void;
  defaultSide?: OrderSide;
  onOrderSuccess?: () => void;
  onDraftChange?: (draft: OrderDraftSnapshot) => void;
}) {
  const router = useRouter();
  const [side, setSide] = useState<OrderSide>(defaultSide);
  const [orderMode, setOrderMode] = useState<"LIMIT" | "MARKET">("LIMIT");
  const [quantity, setQuantity] = useState("");
  const [selectedPct, setSelectedPct] = useState<number | null>(null);
  const [depositOpen, setDepositOpen] = useState(false);

  const isAuthenticated = useAuthStore((s) => s.isAuthenticated);
  const user = useAuthStore((s) => s.user);
  const hideBalances = useAccountModeStore((s) => s.hideBalances);

  const guestBalances = useGuestSandboxStore((s) => s.balances);
  const placeGuestOrder = useGuestSandboxStore((s) => s.placeOrder);

  const onboardingHydrated = useOnboardingStore((s) => s.hydrated);
  const onboardingStep = useOnboardingStore((s) => s.step);
  const spotDepositCueDismissed = useOnboardingStore((s) => s.spotDepositCueDismissed);
  const advanceFrom = useOnboardingStore((s) => s.advanceFrom);
  const dismissTour = useOnboardingStore((s) => s.dismissTour);
  const dismissSpotDepositCue = useOnboardingStore((s) => s.dismissSpotDepositCue);

  const market = useMarketStreamStore((s) => s.market);
  const ticker = useMarketStreamStore((s) => s.ticker);
  const orderBook = useMarketStreamStore((s) => s.orderBook);

  const walletsQuery = useWallets(isAuthenticated);
  const placeOrderMutation = usePlaceOrder(symbol);
  const { getKey, rotateKey } = useIdempotencyKey();

  // Rotate idempotency key whenever user clicks a row in OrderBookPanel or RecentTradesPanel
  useEffect(() => {
    if (priceSelectionSeq > 0) {
      rotateKey();
    }
  }, [priceSelectionSeq, rotateKey]);

  const baseSymbol = market?.baseAsset.symbol ?? symbol.split("_")[0] ?? "BTC";
  const quoteSymbol = market?.quoteAsset.symbol ?? symbol.split("_")[1] ?? "VUSD";
  const priceDecimals = market
    ? stepDecimals(market.filters.priceFilter.tickSize)
    : 2;
  const qtyDecimals = market
    ? stepDecimals(market.filters.lotSize.stepSize)
    : 4;
  const quotePrecision =
    market?.quoteAsset.precision ?? (quoteSymbol === "VUSD" ? 2 : 6);

  const targetScope = market?.scope ?? (symbol.endsWith("_VUSD") ? "DEMO" : "STANDARD");
  const isGuestDummyEligible = !isAuthenticated && targetScope === "DEMO";

  const spotWallets = useMemo(
    () =>
      (walletsQuery.data ?? []).filter(
        (w) => (w.scope ?? "STANDARD") === "STANDARD",
      ),
    [walletsQuery.data],
  );

  const activeWallet = useMemo(() => {
    const targetAsset = side === "BUY" ? quoteSymbol : baseSymbol;
    return walletsQuery.data?.find(
      (w) =>
        w.asset.symbol === targetAsset &&
        (w.scope ?? "STANDARD") === targetScope,
    );
  }, [walletsQuery.data, side, quoteSymbol, baseSymbol, targetScope]);

  const availableSymbol = side === "BUY" ? quoteSymbol : baseSymbol;
  const availableBalance = useMemo(() => {
    if (isAuthenticated) {
      return activeWallet?.available ?? "0";
    }
    if (isGuestDummyEligible) {
      return guestBalances[availableSymbol]?.available ?? "0";
    }
    return "0";
  }, [isAuthenticated, activeWallet, isGuestDummyEligible, guestBalances, availableSymbol]);

  const marketExecutionPrice = useMemo(() => {
    if (!market) return "";
    const tick = toDecimal(market.filters.priceFilter.tickSize);
    if (!tick || tick.lte(0)) return "";

    const rawRef =
      side === "BUY"
        ? orderBook?.asks[0]?.[0] ?? ticker?.bestAsk ?? ticker?.midPrice
        : orderBook?.bids[0]?.[0] ?? ticker?.bestBid ?? ticker?.midPrice;
    const refDec = toDecimal(rawRef);
    if (!refDec || refDec.lte(0)) return "";

    const adjusted =
      side === "BUY"
        ? refDec.mul("1.002").div(tick).ceil().mul(tick)
        : refDec.mul("0.998").div(tick).floor().mul(tick);

    return adjusted.gt(0) ? adjusted.toFixed(priceDecimals) : refDec.toFixed(priceDecimals);
  }, [market, side, orderBook, ticker, priceDecimals]);

  const effectivePrice = orderMode === "MARKET" ? marketExecutionPrice : price;

  useEffect(() => {
    onDraftChange?.({ side, price: effectivePrice, quantity });
  }, [side, effectivePrice, quantity, onDraftChange]);

  const preview = useMemo(
    () =>
      computeOrderPreview({
        side,
        price: effectivePrice,
        quantity,
        takerFeeRate: market?.fees.takerFeeRate ?? "0.001",
        quotePrecision,
      }),
    [side, effectivePrice, quantity, market?.fees.takerFeeRate, quotePrecision],
  );

  const canTradeHere = isAuthenticated || isGuestDummyEligible;
  const isZeroSpotBalance =
    isAuthenticated &&
    targetScope === "STANDARD" &&
    (toDecimal(availableBalance) ?? new Decimal(0)).lte(0);

  const validationError = useMemo(() => {
    if (!market || !canTradeHere) return null;
    if (orderMode === "MARKET") {
      if (!quantity) return null;
      if (!effectivePrice) return "Waiting for live book quotes";
    } else if (!price && !quantity) {
      return null;
    }

    const basicError = validateOrderInput(market, effectivePrice, quantity);
    if (basicError) return basicError;

    if (preview.valid) {
      const avail = toDecimal(availableBalance);
      if (avail && preview.requiredLock.gt(avail)) {
        return `Insufficient ${availableSymbol} balance`;
      }
    }

    return null;
  }, [
    market,
    canTradeHere,
    orderMode,
    price,
    quantity,
    effectivePrice,
    preview,
    availableBalance,
    availableSymbol,
  ]);

  function handlePercentSelect(pct: number) {
    if (!market || !canTradeHere) return;
    const calcPrice =
      orderMode === "MARKET"
        ? marketExecutionPrice
        : price || ticker?.midPrice || "";

    if (orderMode === "LIMIT" && !price && calcPrice) {
      onPriceChange(formatDecimal(calcPrice, priceDecimals, ""));
    }

    const nextQty = computePercentageQuantity({
      side,
      percentage: pct,
      price: calcPrice,
      availableBalance,
      market,
    });
    setSelectedPct(pct);
    setQuantity(nextQty === "0" ? "" : nextQty);
    rotateKey();
  }

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    if (!market) return;

    const filterError = validateOrderInput(market, effectivePrice, quantity);
    if (filterError) {
      toast.error(filterError);
      return;
    }

    const avail = toDecimal(availableBalance);
    if (avail && preview.valid && preview.requiredLock.gt(avail)) {
      toast.error(`Insufficient ${availableSymbol} balance`);
      return;
    }

    const normalizedPrice = new Decimal(effectivePrice.trim()).toFixed(priceDecimals);
    const normalizedQty = new Decimal(quantity.trim()).toFixed(qtyDecimals);

    if (!isAuthenticated) {
      try {
        const guestOrder = placeGuestOrder({
          market,
          side,
          price: normalizedPrice,
          quantity: normalizedQty,
          bestBid: orderBook?.bids[0]?.[0] ?? ticker?.bestBid ?? null,
          bestAsk: orderBook?.asks[0]?.[0] ?? ticker?.bestAsk ?? null,
        });
        rotateKey();
        setQuantity("");
        setSelectedPct(null);
        advanceFrom("pick_price");
        advanceFrom("place_dummy");
        toast.success(`${formatExecutionToast(guestOrder, baseSymbol)} (Dummy)`);
        onOrderSuccess?.();
      } catch (error) {
        toast.error(error instanceof Error ? error.message : "Dummy order failed");
      }
      return;
    }

    const key = getKey();
    try {
      const result = await placeOrderMutation.mutateAsync({
        payload: {
          marketSymbol: market.symbol,
          side,
          type: "LIMIT",
          price: normalizedPrice,
          quantity: normalizedQty,
        },
        idempotencyKey: key,
      });

      rotateKey();
      setQuantity("");
      setSelectedPct(null);
      toast.success(formatExecutionToast(result.order, baseSymbol));
      onOrderSuccess?.();
    } catch (error) {
      toast.error(formatApiError(error, "Order submission failed"));
    }
  }

  const takerFeePct = market
    ? `${new Decimal(market.fees.takerFeeRate).mul(100).toFixed(2)}%`
    : "0.10%";

  const showDummyOrderCoach =
    onboardingHydrated &&
    !isAuthenticated &&
    isGuestDummyEligible &&
    onboardingStep === "place_dummy";

  const showSpotDepositPulse =
    onboardingHydrated && isZeroSpotBalance && !spotDepositCueDismissed;

  return (
    <div className="relative flex h-full min-h-0 flex-col justify-between bg-surface p-3">
      <form onSubmit={handleSubmit} className="flex h-full min-h-0 flex-col justify-between gap-2.5">
        <div className="min-h-0 flex-1 space-y-3 overflow-y-auto pr-0.5">
          {/* 1. Buy / Sell Toggle */}
          <div className="grid grid-cols-2 rounded-lg border border-border bg-secondary/70 p-0.5">
            <button
              type="button"
              onClick={() => {
                setSide("BUY");
                setSelectedPct(null);
                rotateKey();
              }}
              className={cn(
                "h-8 rounded-md text-xs font-bold transition-all",
                side === "BUY"
                  ? "bg-buy text-primary-foreground"
                  : "text-muted-foreground hover:text-foreground",
              )}
            >
              Buy
            </button>
            <button
              type="button"
              onClick={() => {
                setSide("SELL");
                setSelectedPct(null);
                rotateKey();
              }}
              className={cn(
                "h-8 rounded-md text-xs font-bold transition-all",
                side === "SELL"
                  ? "bg-sell text-white"
                  : "text-muted-foreground hover:text-foreground",
              )}
            >
              Sell
            </button>
          </div>

          {/* Order Type + Scoped Balance */}
          <div className="flex items-center justify-between border-b border-border pb-2 text-xs">
            <div className="flex items-center gap-3">
              {(["LIMIT", "MARKET"] as const).map((m) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => {
                    setOrderMode(m);
                    rotateKey();
                  }}
                  className={cn(
                    "pb-2 -mb-2.5 border-b-2 text-[11px] font-semibold transition-colors",
                    orderMode === m
                      ? "border-buy text-foreground"
                      : "border-transparent text-muted-foreground hover:text-foreground",
                  )}
                >
                  {m === "LIMIT" ? "Limit" : "Market"}
                </button>
              ))}
            </div>

            <div className="font-mono text-[11px] tabular-nums text-muted-foreground">
              <span className="font-semibold text-foreground">
                {canTradeHere
                  ? maskIfHidden(
                      formatGroupedDecimal(availableBalance, side === "BUY" ? 2 : 4, "0"),
                      hideBalances,
                    )
                  : "0.00"}
              </span>{" "}
              {availableSymbol}
            </div>
          </div>

          {/* Connected 0.00 STANDARD Account Empty-State Action */}
          {isZeroSpotBalance ? (
            <button
              type="button"
              onClick={() => {
                dismissSpotDepositCue();
                setDepositOpen(true);
              }}
              className={cn(
                "flex w-full items-center justify-between rounded-lg border border-amber-500/35 bg-amber-500/10 px-2.5 py-2 text-left text-[11px] font-semibold text-amber-300 transition-colors hover:border-amber-400/60 hover:bg-amber-500/15",
                showSpotDepositPulse && "beacon-ring",
              )}
            >
              <span className="inline-flex items-center gap-2 font-mono tabular-nums">
                {showSpotDepositPulse ? <PulseDot tone="amber" /> : <ArrowDownLeft className="size-3.5" />}
                <span>Balance: 0.00 {availableSymbol}</span>
              </span>
              <span className="text-buy underline underline-offset-2">
                Deposit Funds →
              </span>
            </button>
          ) : null}

          {/* 2. Price Input */}
          {orderMode === "LIMIT" ? (
            <div className="space-y-1">
              <div className="flex items-center justify-between text-[11px]">
                <Label htmlFor="order-price" className="text-[11px] text-muted-foreground">
                  Price
                </Label>
                {ticker?.midPrice ? (
                  <button
                    type="button"
                    onClick={() => {
                      onPriceChange(formatDecimal(ticker.midPrice, priceDecimals, ""));
                      rotateKey();
                    }}
                    className="font-mono text-[11px] tabular-nums text-buy hover:underline"
                  >
                    Mid {formatDecimal(ticker.midPrice, priceDecimals)}
                  </button>
                ) : null}
              </div>
              <div className="relative flex items-center">
                <Input
                  id="order-price"
                  type="text"
                  inputMode="decimal"
                  autoComplete="off"
                  spellCheck={false}
                  maxLength={28}
                  value={price}
                  onChange={(e) => {
                    onPriceChange(sanitizeDecimalInput(e.target.value));
                    rotateKey();
                  }}
                  placeholder={
                    ticker ? formatDecimal(ticker.midPrice, priceDecimals) : "0.00"
                  }
                  className="h-9 rounded-lg border-border bg-secondary/60 pr-14 font-mono text-xs font-semibold tabular-nums"
                />
                <span className="pointer-events-none absolute right-2.5 font-mono text-[10px] font-semibold text-muted-foreground">
                  {quoteSymbol}
                </span>
              </div>
            </div>
          ) : (
            <div className="flex h-9 items-center justify-between rounded-lg border border-border bg-secondary/40 px-3 text-xs">
              <span className="text-muted-foreground">Price</span>
              <span className="font-mono text-[11px] font-semibold text-foreground">
                Best Live Quote
              </span>
            </div>
          )}

          {/* 3. Amount Input + 25/50/75/100% Chips */}
          <div className="relative space-y-1.5">
            <div className="flex items-center justify-between text-[11px]">
              <Label htmlFor="order-qty" className="inline-flex items-center gap-1.5 text-[11px] text-muted-foreground">
                <span>Amount</span>
                {showDummyOrderCoach ? <PulseDot /> : null}
              </Label>
              <span className="font-mono text-[10px] text-muted-foreground">
                Min {market?.filters.lotSize.minQty ?? "0.0001"}
              </span>
            </div>
            <div className="relative flex items-center">
              <Input
                id="order-qty"
                type="text"
                inputMode="decimal"
                autoComplete="off"
                spellCheck={false}
                maxLength={28}
                value={quantity}
                onChange={(e) => {
                  setQuantity(sanitizeDecimalInput(e.target.value));
                  setSelectedPct(null);
                  rotateKey();
                }}
                placeholder="0.00"
                className="h-9 rounded-lg border-border bg-secondary/60 pr-14 font-mono text-xs font-semibold tabular-nums"
              />
              <span className="pointer-events-none absolute right-2.5 font-mono text-[10px] font-semibold text-muted-foreground">
                {baseSymbol}
              </span>
            </div>

            <div className="grid grid-cols-4 gap-1.5 pt-0.5">
              {PERCENT_PRESETS.map((pct) => (
                <button
                  key={pct}
                  type="button"
                  disabled={!canTradeHere || !market}
                  onClick={() => handlePercentSelect(pct)}
                  className={cn(
                    "rounded-md border py-1 font-mono text-[11px] font-semibold tabular-nums transition-colors disabled:opacity-40",
                    selectedPct === pct
                      ? "border-buy/50 bg-buy/15 text-buy"
                      : "border-border bg-secondary/50 text-muted-foreground hover:border-foreground/20 hover:text-foreground",
                  )}
                >
                  {pct}%
                </button>
              ))}
            </div>

            {showDummyOrderCoach ? (
              <GuidedCoachPopup
                stepLabel="Step 2 / 3"
                title="Place a $100k dummy order"
                caption="Click 25% then press Buy to simulate a fill."
                align="right"
                onDismiss={dismissTour}
                className="absolute"
              />
            ) : null}
          </div>

          {validationError ? (
            <p className="rounded-md border border-sell/30 bg-sell/10 px-2.5 py-1.5 text-[11px] text-sell">
              {validationError}
            </p>
          ) : null}

          {isAuthenticated && user && user.status !== "ACTIVE" ? (
            <div className="rounded-md border border-amber-500/30 bg-amber-500/10 px-2.5 py-1.5 text-[11px] text-amber-300">
              {user.status === "PENDING_VERIFICATION" ? (
                <>
                  Email unverified.{" "}
                  <Link href="/verify-email" className="font-semibold text-buy underline">
                    Verify now
                  </Link>
                </>
              ) : (
                "Trading disabled for this account."
              )}
            </div>
          ) : null}
        </div>

        {/* 4. Compact Order Total + Primary Submit */}
        <div className="shrink-0 space-y-2 border-t border-border pt-2">
          <OrderHelperButton
            marketSymbol={market?.symbol ?? symbol}
            side={side}
            price={effectivePrice}
            quantity={quantity}
            isAuthenticated={isAuthenticated}
          />
          <div className="space-y-1 text-[11px]">
            <div className="flex items-center justify-between">
              <span className="text-muted-foreground">Total</span>
              <span className="font-mono font-semibold tabular-nums text-foreground">
                {preview.valid
                  ? `${formatGroupedDecimal(preview.notional, 2)} ${quoteSymbol}`
                  : `0.00 ${quoteSymbol}`}
              </span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-muted-foreground">Fee ({takerFeePct})</span>
              <span className="font-mono tabular-nums text-muted-foreground">
                {preview.valid
                  ? `${preview.estimatedFee.toFixed(quoteSymbol === "VUSD" ? 2 : 4)} ${quoteSymbol}`
                  : `0.00 ${quoteSymbol}`}
              </span>
            </div>
          </div>

          {!isAuthenticated && !isGuestDummyEligible ? (
            <div className="grid grid-cols-2 gap-1.5">
              <Button
                type="button"
                variant="outline"
                onClick={() => router.push(`/trade/${switchPairScope(symbol, "DEMO")}`)}
                className="h-9 rounded-lg text-xs font-semibold"
              >
                Try Dummy
              </Button>
              <Button
                asChild
                className="h-9 rounded-lg bg-buy text-xs font-bold text-primary-foreground hover:bg-buy/90"
              >
                <Link href="/register">Connect Spot</Link>
              </Button>
            </div>
          ) : (
            <Button
              type="submit"
              disabled={
                placeOrderMutation.isPending ||
                !market ||
                market.status !== "TRADING" ||
                (isAuthenticated && user?.status !== "ACTIVE") ||
                Boolean(validationError) ||
                !quantity
              }
              className={cn(
                "h-9 w-full rounded-lg text-xs font-bold transition-all",
                side === "BUY"
                  ? "bg-buy text-primary-foreground hover:bg-buy/90"
                  : "bg-sell text-white hover:bg-sell/90",
              )}
            >
              {placeOrderMutation.isPending ? (
                <span className="inline-flex items-center gap-2">
                  <Loader2 className="size-3.5 animate-spin" />
                  Submitting...
                </span>
              ) : (
                `${side === "BUY" ? "Buy" : "Sell"} ${baseSymbol}${!isAuthenticated ? " (Dummy)" : ""}`
              )}
            </Button>
          )}
        </div>
      </form>

      {isAuthenticated && targetScope === "STANDARD" ? (
        <DepositDialog
          open={depositOpen}
          onOpenChange={setDepositOpen}
          wallets={spotWallets}
          defaultAsset={availableSymbol === "INR" ? "USDT" : availableSymbol}
        />
      ) : null}
    </div>
  );
}

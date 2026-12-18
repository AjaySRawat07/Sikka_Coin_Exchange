import crypto from "node:crypto";
import { OrderSide, Prisma, WalletScope } from "@prisma/client";
import { Decimal } from "decimal.js";
import { BadRequestError, NotFoundError } from "../../utils/errors.js";
import { behaviorService } from "../behavior/behavior.service.js";
import type { BehaviorProfile, BehaviorScope } from "../behavior/behavior.calculator.js";
import { binanceOracle } from "../market-data/binance-oracle.client.js";
import { marketRepository } from "../market/market.repository.js";
import { validateOrderAgainstMarket } from "../market/market.validator.js";
import { bookRegistry } from "../matching/book-registry.js";
import { computeRequiredLock } from "../order/order-lock.utils.js";
import { orderRepository } from "../order/order.repository.js";
import { validateAiTextGuardrails } from "./ai.guardrails.js";
import { aiTokenGuard, type AiResponseMeta, type AiTokenGuard } from "./ai.token-guard.js";

/**
 * STRICT READ-ONLY CONTRACT:
 * Never imports OrderService.placeLimitOrder, OrderService.cancelOrder,
 * or any wallet/deposit/withdrawal mutation.
 */

export interface MarketBriefSnapshot {
  externalSymbol: string;
  midPrice: string | null;
  spreadBps: string | null;
  change24hPct: string | null;
  isStale: boolean;
  top10BidQty: string;
  top10AskQty: string;
  bidDepthSharePct: string;
  askDepthSharePct: string;
}

export interface MarketBriefResult {
  symbol: string;
  externalSymbol: string;
  summary: string;
  snapshot: MarketBriefSnapshot;
  aiMeta: AiResponseMeta;
}

export interface OrderCheckMetrics {
  marketSymbol: string;
  scope: "DEMO" | "STANDARD";
  side: "BUY" | "SELL";
  valid: boolean;
  filterValid: boolean;
  sufficientBalance: boolean;
  errorCodes: string[];
  requiredLock: string;
  lockedAsset: string;
  availableBalance: string;
  notionalQuote: string;
  estimatedTakerFee: string;
  takerFeePct: string;
  midPrice: string | null;
  distanceFromMidBps: string | null;
}

export interface OrderCheckResult {
  metrics: OrderCheckMetrics;
  bullets: string[];
  aiMeta: AiResponseMeta;
}

export interface BehaviorCoachResult {
  scope: BehaviorScope;
  eligibleForLlm: boolean;
  reflectionQuestion: string | null;
  observations: string[];
  profile: BehaviorProfile;
  aiMeta: AiResponseMeta;
}

function readEnvTtl(name: string, fallbackSeconds: number): number {
  const n = Number(process.env[name]);
  return Number.isFinite(n) && n >= 5 ? Math.floor(n) : fallbackSeconds;
}

function buildDeterministicBriefLine(snap: MarketBriefSnapshot): string {
  const parts: string[] = [];
  if (snap.change24hPct !== null) {
    const dec = new Decimal(snap.change24hPct);
    parts.push(`24h ${dec.gte(0) ? "+" : ""}${dec.toFixed(2)}%`);
  } else if (snap.midPrice !== null) {
    parts.push(`Mid ${snap.midPrice}`);
  } else {
    parts.push("Awaiting oracle quote");
  }

  if (snap.spreadBps !== null) {
    parts.push(`Spread ${snap.spreadBps} bps`);
  }

  parts.push(`Bid depth ${snap.bidDepthSharePct}% vs Ask ${snap.askDepthSharePct}%`);
  return parts.join(" · ");
}

function buildDeterministicOrderBullets(metrics: OrderCheckMetrics, filterMsg?: string): string[] {
  const bullets: string[] = [];
  if (!metrics.filterValid && filterMsg) {
    bullets.push(filterMsg);
  } else {
    bullets.push(`Passes ${metrics.marketSymbol} tick, step, and notional filters.`);
  }

  if (!metrics.sufficientBalance) {
    bullets.push(`Insufficient ${metrics.lockedAsset} balance for required lock.`);
  } else {
    bullets.push(
      `Locks ${metrics.requiredLock} ${metrics.lockedAsset} (includes ${metrics.takerFeePct}% max taker fee).`,
    );
  }

  if (metrics.distanceFromMidBps !== null) {
    const dist = new Decimal(metrics.distanceFromMidBps);
    const dir = dist.gte(0) ? "above" : "below";
    bullets.push(`Limit price sits ${dist.abs().toFixed(1)} bps ${dir} live mid.`);
  }

  return bullets.slice(0, 3);
}

function buildDeterministicCoachPayload(profile: BehaviorProfile): {
  reflectionQuestion: string;
  observations: string[];
} {
  const takerPct = profile.takerSharePct ?? "0.0";
  const winPct = profile.winRatePct ?? "0.0";
  const feeDrag = profile.feeDragPct ?? "0.000";

  const reflectionQuestion =
    profile.postLossSizingRatio && new Decimal(profile.postLossSizingRatio).gt("1.15")
      ? `Before your next order after a loss, why is post-loss size ${profile.postLossSizingRatio}x your post-gain average?`
      : `Could resting more passive limit orders reduce your ${takerPct}% taker share and ${feeDrag}% fee drag?`;

  const obs1 = `Win rate is ${winPct}% across ${profile.closedRoundTrips} closed round-trips (${profile.winCount} wins, ${profile.lossCount} losses).`;
  const obs2 = profile.postLossSizingRatio
    ? `Taker share is ${takerPct}% with ${feeDrag}% fee drag and ${profile.postLossSizingRatio}x post-loss sizing ratio.`
    : `Taker share is ${takerPct}% across ${profile.totalFills} fills with ${feeDrag}% cumulative fee drag.`;

  return {
    reflectionQuestion,
    observations: [obs1, obs2],
  };
}

export class AiSpotsService {
  private readonly guard: AiTokenGuard;
  private readonly nowFn: () => number;

  constructor(options?: { guard?: AiTokenGuard; nowFn?: () => number }) {
    this.guard = options?.guard ?? aiTokenGuard;
    this.nowFn = options?.nowFn ?? (() => Date.now());
  }

  // Spot 1: Public cached 1-line terminal market brief (BTC_USDT and BTC_VUSD share externalSymbol cache!)
  async getMarketBrief(rawSymbol: string): Promise<MarketBriefResult> {
    const symbol = rawSymbol.trim().toUpperCase();
    const market = await marketRepository.findBySymbol(symbol);
    if (!market) {
      throw new NotFoundError(`Market '${symbol}' was not found`);
    }

    const externalSymbol = (market.externalSymbol ?? market.symbol).trim().toUpperCase();
    const ticker = binanceOracle.getTicker(externalSymbol);
    const book = bookRegistry.getSnapshot(market.id, 10);

    let bidSum = new Decimal(0);
    for (const [, qty] of book.bids) {
      bidSum = bidSum.plus(new Decimal(qty));
    }
    let askSum = new Decimal(0);
    for (const [, qty] of book.asks) {
      askSum = askSum.plus(new Decimal(qty));
    }
    const totalDepth = bidSum.plus(askSum);
    const bidShare = totalDepth.gt(0)
      ? bidSum.div(totalDepth).mul(100).toFixed(0)
      : "50";
    const askShare = totalDepth.gt(0)
      ? new Decimal(100).minus(new Decimal(bidShare)).toFixed(0)
      : "50";

    const snapshot: MarketBriefSnapshot = {
      externalSymbol,
      midPrice: ticker ? ticker.midPrice.toFixed() : null,
      spreadBps: ticker ? ticker.spreadBps.toFixed(2) : null,
      change24hPct: ticker?.priceChangePercent24h
        ? ticker.priceChangePercent24h.toFixed(2)
        : null,
      isStale: ticker ? ticker.isStale : true,
      top10BidQty: bidSum.toFixed(4),
      top10AskQty: askSum.toFixed(4),
      bidDepthSharePct: bidShare,
      askDepthSharePct: askShare,
    };

    const ttlSeconds = readEnvTtl("AI_BRIEF_TTL_SECONDS", 900);
    const bucket15m = Math.floor(this.nowFn() / (15 * 60 * 1_000));
    const cacheKey = `ai:market-brief:${externalSymbol}:${bucket15m}`;
    const deterministicLine = buildDeterministicBriefLine(snapshot);

    const { value, aiMeta } = await this.guard.getOrComputeCached<{
      summary: string;
      snapshot: MarketBriefSnapshot;
    }>({
      key: cacheKey,
      ttlSeconds,
      fallback: () => ({ summary: deterministicLine, snapshot }),
      compute: async () => {
        if (!snapshot.midPrice || snapshot.isStale) {
          return {
            value: { summary: deterministicLine, snapshot },
            source: "fallback",
          };
        }

        const llm = await this.guard.runGuardedLlm<string>({
          maxOutputTokens: 80,
          systemInstruction:
            "Summarize live crypto order-book metrics in ONE plain line (max 18 words). Cite ONLY numbers present in the JSON. No price predictions, no buy/sell advice.",
          prompt: JSON.stringify(snapshot),
          fallback: () => deterministicLine,
          validateAndParse: (rawText) => {
            const singleLine = rawText.replace(/\s+/g, " ").replace(/^[-*•]\s*/, "").trim();
            const wordCount = singleLine.split(/\s+/).filter(Boolean).length;
            if (wordCount > 24) {
              return { valid: false, reason: "TOO_MANY_WORDS" };
            }
            const check = validateAiTextGuardrails({
              text: singleLine,
              maxChars: 180,
              allowedNumbersSource: snapshot,
              enforceNumericTraceability: true,
            });
            return check.valid
              ? { valid: true, value: singleLine }
              : { valid: false, reason: check.reason ?? "GUARDRAIL_REJECTED" };
          },
        });

        return {
          value: { summary: llm.value, snapshot },
          source: llm.source,
          ...(llm.model ? { model: llm.model } : {}),
        };
      },
    });

    return {
      symbol: market.symbol,
      externalSymbol,
      summary: value.summary,
      snapshot: value.snapshot,
      aiMeta,
    };
  }

  // Spot 2: Authenticated Order Ticket check (zero PII in shared Redis fingerprint cache!)
  async checkOrderIdea(params: {
    userId: string;
    marketSymbol: string;
    side: "BUY" | "SELL";
    price: string;
    quantity: string;
  }): Promise<OrderCheckResult> {
    const symbol = params.marketSymbol.trim().toUpperCase();
    const market = await orderRepository.findMarketBySymbol(symbol);
    if (!market) {
      throw new NotFoundError(`Market '${symbol}' was not found`);
    }

    let priceDec: Prisma.Decimal;
    let qtyDec: Prisma.Decimal;
    try {
      priceDec = new Prisma.Decimal(params.price.trim());
      qtyDec = new Prisma.Decimal(params.quantity.trim());
    } catch {
      throw new BadRequestError("Price and quantity must be valid decimal strings");
    }

    if (!priceDec.isFinite() || priceDec.lte(0) || !qtyDec.isFinite() || qtyDec.lte(0)) {
      throw new BadRequestError("Price and quantity must be greater than zero");
    }

    const sideEnum = params.side === "SELL" ? OrderSide.SELL : OrderSide.BUY;
    const marketScope = market.scope ?? WalletScope.STANDARD;
    const scopeLabel: "DEMO" | "STANDARD" = marketScope === WalletScope.DEMO ? "DEMO" : "STANDARD";

    const filterRes = validateOrderAgainstMarket(market, {
      price: priceDec,
      quantity: qtyDec,
    });
    const lockInfo = computeRequiredLock(market, sideEnum, priceDec, qtyDec);
    const wallet = await orderRepository.findWalletByUserAndAsset(
      params.userId,
      lockInfo.lockedAssetId,
      marketScope,
    );

    const availableDec = wallet?.available ?? new Prisma.Decimal(0);
    const sufficientBalance = availableDec.gte(lockInfo.requiredLock);

    const errorCodes: string[] = [];
    if (!filterRes.valid) {
      errorCodes.push(filterRes.code);
    }
    if (!sufficientBalance) {
      errorCodes.push("INSUFFICIENT_BALANCE");
    }
    errorCodes.sort();

    const quotePrec = market.quoteAsset.precision;
    const notional = priceDec.mul(qtyDec);
    const estTakerFee = notional
      .mul(market.takerFeeRate)
      .toDecimalPlaces(quotePrec, Prisma.Decimal.ROUND_DOWN);
    const takerFeePct = market.takerFeeRate.mul(100).toFixed(2);

    const marketMeta = await marketRepository.findBySymbol(symbol);
    const extSymbol = marketMeta?.externalSymbol ?? null;
    const ticker = extSymbol ? binanceOracle.getTicker(extSymbol) : null;
    const midDec = ticker && !ticker.isStale ? ticker.midPrice : null;
    const distanceBpsDec =
      midDec && midDec.gt(0)
        ? priceDec.minus(midDec).div(midDec).mul(10_000)
        : null;

    const bucketedDistanceBps = distanceBpsDec
      ? String(Math.round(distanceBpsDec.toNumber() / 25) * 25)
      : "NO_MID";

    const metrics: OrderCheckMetrics = {
      marketSymbol: market.symbol,
      scope: scopeLabel,
      side: params.side,
      valid: filterRes.valid && sufficientBalance,
      filterValid: filterRes.valid,
      sufficientBalance,
      errorCodes,
      requiredLock: lockInfo.requiredLock.toFixed(),
      lockedAsset: lockInfo.lockedAssetSymbol,
      availableBalance: availableDec.toFixed(),
      notionalQuote: notional.toFixed(quotePrec),
      estimatedTakerFee: estTakerFee.toFixed(quotePrec),
      takerFeePct,
      midPrice: midDec ? midDec.toFixed() : null,
      distanceFromMidBps: distanceBpsDec ? distanceBpsDec.toFixed(1) : null,
    };

    const deterministicBullets = buildDeterministicOrderBullets(
      metrics,
      filterRes.valid ? undefined : filterRes.message,
    );

    // Zero PII in shared cache key: hashes only structural rule outcome + bucketed distance
    const nonPiiFingerprint = {
      marketSymbol: market.symbol,
      side: params.side,
      errorCodes,
      sufficientBalance,
      bucketedDistanceBps,
      takerFeePct,
      tickSize: market.tickSize.toFixed(),
      stepSize: market.stepSize.toFixed(),
      minNotional: market.minNotional.toFixed(),
    };
    const fpHash = crypto
      .createHash("sha256")
      .update(JSON.stringify(nonPiiFingerprint))
      .digest("hex")
      .slice(0, 32);

    const ttlSeconds = readEnvTtl("AI_ORDER_CHECK_TTL_SECONDS", 600);
    const cacheKey = `ai:order-check:${fpHash}`;

    const { value: bullets, aiMeta } = await this.guard.getOrComputeCached<string[]>({
      key: cacheKey,
      ttlSeconds,
      fallback: () => deterministicBullets,
      compute: async () => {
        const llm = await this.guard.runGuardedLlm<string[]>({
          userId: params.userId,
          maxOutputTokens: 120,
          systemInstruction:
            "Write 2 or 3 concise educational bullets (max 12 words each, starting with '- ') explaining this limit order check status, fee rule, and distance from mid. Never recommend buying/selling or predict prices.",
          prompt: JSON.stringify(nonPiiFingerprint),
          fallback: () => deterministicBullets,
          validateAndParse: (rawText) => {
            const guardCheck = validateAiTextGuardrails({
              text: rawText,
              maxChars: 320,
              enforceNumericTraceability: false,
            });
            if (!guardCheck.valid) {
              return { valid: false, reason: guardCheck.reason ?? "GUARDRAIL_REJECTED" };
            }
            const lines = rawText
              .split(/\r?\n/)
              .map((l) => l.trim().replace(/^[-*•]\s*/, "").trim())
              .filter((l) => l.length > 0)
              .slice(0, 3);
            if (lines.length < 2) {
              return { valid: false, reason: "TOO_FEW_BULLETS" };
            }
            return { valid: true, value: lines };
          },
        });

        return {
          value: llm.value,
          source: llm.source,
          ...(llm.model ? { model: llm.model } : {}),
        };
      },
    });

    return {
      metrics,
      bullets,
      aiMeta,
    };
  }

  // Spot 3: Authenticated Post-Trade Behavior Coach (0 LLM calls below 30 closed round-trips!)
  async getBehaviorCoach(params: {
    userId: string;
    scope: BehaviorScope;
  }): Promise<BehaviorCoachResult> {
    const profile = await behaviorService.getUserBehaviorProfile(
      params.userId,
      params.scope,
    );
    const nowIso = new Date(this.nowFn()).toISOString();
    const ttlSeconds = readEnvTtl("AI_COACH_TTL_SECONDS", 3600);
    const expIso = new Date(this.nowFn() + ttlSeconds * 1_000).toISOString();

    if (profile.closedRoundTrips === 0) {
      return {
        scope: params.scope,
        eligibleForLlm: false,
        reflectionQuestion: null,
        observations: [
          `No closed trades in ${params.scope} mode yet. Complete Buy + Sell round-trips to start tracking.`,
        ],
        profile,
        aiMeta: {
          source: "fallback",
          cached: false,
          generatedAt: nowIso,
          expiresAt: expIso,
        },
      };
    }

    if (!profile.hasEnoughData) {
      return {
        scope: params.scope,
        eligibleForLlm: false,
        reflectionQuestion: null,
        observations: [
          `Collecting data (${profile.closedRoundTrips}/${profile.minimumRequired} closed trades). Need ${profile.minimumRequired} for coaching.`,
        ],
        profile,
        aiMeta: {
          source: "fallback",
          cached: false,
          generatedAt: nowIso,
          expiresAt: expIso,
        },
      };
    }

    const cacheKey = `ai:coach:${params.userId}:${params.scope}:${profile.lastTradeSequence}`;
    const deterministic = buildDeterministicCoachPayload(profile);

    const { value, aiMeta } = await this.guard.getOrComputeCached<{
      reflectionQuestion: string;
      observations: string[];
    }>({
      key: cacheKey,
      ttlSeconds,
      fallback: () => deterministic,
      compute: async () => {
        const llm = await this.guard.runGuardedLlm<{
          reflectionQuestion: string;
          observations: string[];
        }>({
          userId: params.userId,
          maxOutputTokens: 180,
          systemInstruction: [
            "You are an objective post-trade behavior coach.",
            "Output EXACTLY 3 lines using ONLY numbers present in the JSON (never predict market prices or give buy/sell advice):",
            "Q: <one short reflection question under 20 words>",
            "- <grounded observation 1 citing exact JSON metric>",
            "- <grounded observation 2 citing exact JSON metric>",
          ].join("\n"),
          prompt: JSON.stringify(profile),
          fallback: () => deterministic,
          validateAndParse: (rawText) => {
            const check = validateAiTextGuardrails({
              text: rawText,
              maxChars: 420,
              allowedNumbersSource: profile,
              enforceNumericTraceability: true,
            });
            if (!check.valid) {
              return { valid: false, reason: check.reason ?? "GUARDRAIL_REJECTED" };
            }

            const lines = rawText
              .split(/\r?\n/)
              .map((l) => l.trim())
              .filter(Boolean);
            const qLine = lines.find((l) => /^Q:/i.test(l) || l.endsWith("?"));
            const bullets = lines
              .filter((l) => l !== qLine)
              .map((l) => l.replace(/^[-*•]\s*/, "").trim())
              .filter(Boolean)
              .slice(0, 2);

            if (!qLine || bullets.length < 2) {
              return { valid: false, reason: "INVALID_COACH_FORMAT" };
            }

            return {
              valid: true,
              value: {
                reflectionQuestion: qLine.replace(/^Q:\s*/i, "").trim(),
                observations: bullets,
              },
            };
          },
        });

        return {
          value: llm.value,
          source: llm.source,
          ...(llm.model ? { model: llm.model } : {}),
        };
      },
    });

    return {
      scope: params.scope,
      eligibleForLlm: true,
      reflectionQuestion: value.reflectionQuestion,
      observations: value.observations,
      profile,
      aiMeta,
    };
  }
}

export const aiSpotsService = new AiSpotsService();

import crypto from "node:crypto";
import {
  GoogleGenAI,
  Type,
  type Content,
  type FunctionDeclaration,
} from "@google/genai";
import { redisCacheGet, redisCacheSet } from "../../infra/redis.js";
import { redisClient } from "../../config/redis.js";
import { aiTokenGuard, getUtcDateKey } from "./ai.token-guard.js";
import { isQuotaOrTransientProviderError } from "./ai.provider.js";
import type { CandleInterval } from "../market-data/binance-oracle.client.js";
import type { AiChatRequestInput } from "./ai.schema.js";
import {
  getAccountContextTool,
  getMarketSnapshotTool,
  getTechnicalSignalsTool,
  validateOrderIdeaTool,
} from "./ai.tools.js";

const SYSTEM_INSTRUCTION = [
  "You are SIKKA AI Guide, a strictly READ-ONLY educational crypto trading copilot on Sikka Exchange.",
  "HARD RULES:",
  "1. Respond ONLY in 3 to 5 concise bullet points starting with '- '. No long paragraphs, no intro/outro fluff.",
  "2. Educational suggestions only: never promise profit, never give financial advice, and NEVER claim to place, cancel, or execute orders or transfers.",
  "3. If the user asks you to buy, sell, execute, place, cancel, or withdraw, explicitly state in bullet 1 that you are read-only and cannot execute actions—then explain how they can review or place it in the Order Ticket.",
  "4. NEVER invent or mentally calculate prices, spreads, RSI, EMA, ATR, fees, or balances. Always call the provided deterministic tools first and cite exact tool numbers.",
].join("\n");

const EXECUTION_INTENT_REGEX =
  /\b(place|execute|submit|buy\s+for\s+me|sell\s+for\s+me|cancel\s+my|close\s+my|withdraw\s+my|run\s+order|auto[-\s]?trade)\b/i;

export type AiToolName =
  | "get_market_snapshot"
  | "get_technical_signals"
  | "get_account_context"
  | "validate_order_idea";

export type ToolExecutor = (
  name: AiToolName,
  args: Record<string, unknown>,
) => Promise<unknown>;

export interface AiLlmAdapter {
  readonly providerName: string;
  readonly modelName: string;
  isConfigured(): boolean;
  generateReply(params: {
    systemInstruction: string;
    userPrompt: string;
    executeTool: ToolExecutor;
  }): Promise<{ text: string; toolsUsed: AiToolName[] }>;
}

const GEMINI_TOOL_DECLARATIONS: FunctionDeclaration[] = [
  {
    name: "get_market_snapshot",
    description:
      "Fetch live mid price, spread in bps, 24h change, top-10 bid/ask depth imbalance, and market filters.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        symbol: {
          type: Type.STRING,
          description: "Market pair symbol such as BTC_VUSD or BTC_USDT",
        },
      },
      required: ["symbol"],
    },
  },
  {
    name: "get_technical_signals",
    description:
      "Compute deterministic EMA(9), EMA(21), RSI(14), and ATR(14) volatility signals from historical candles.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        symbol: { type: Type.STRING },
        interval: {
          type: Type.STRING,
          description: "Candle timeframe: 1m, 5m, 15m, 1h, 4h, or 1d",
        },
      },
      required: ["symbol"],
    },
  },
  {
    name: "get_account_context",
    description:
      "Read the user's scoped DEMO/STANDARD balances (or guest dummy balances) and open orders.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        scope: {
          type: Type.STRING,
          description: "DEMO or STANDARD",
        },
      },
      required: ["scope"],
    },
  },
  {
    name: "validate_order_idea",
    description:
      "Dry-run validate a BUY or SELL limit order against market tickSize, stepSize, minNotional, fees, and available balance without placing an order.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        symbol: { type: Type.STRING },
        side: { type: Type.STRING, description: "BUY or SELL" },
        price: { type: Type.STRING, description: "Decimal price string" },
        quantity: { type: Type.STRING, description: "Decimal quantity string" },
      },
      required: ["symbol", "side", "price", "quantity"],
    },
  },
];

function resolveGeminiApiKey(): string {
  return (
    process.env.GEMINI_API_KEY?.trim() ||
    process.env.AI_API_KEY?.trim() ||
    ""
  );
}

function isAiFeatureFlagEnabled(): boolean {
  return process.env.ENABLE_AI_FEATURES?.trim().toLowerCase() === "true";
}

export class GeminiLlmAdapter implements AiLlmAdapter {
  readonly providerName = "gemini";
  readonly modelName: string;

  constructor(modelName?: string) {
    this.modelName =
      modelName ??
      process.env.AI_PRIMARY_MODEL?.trim() ??
      process.env.GEMINI_MODEL?.trim() ??
      "gemini-3.8-flash";
  }

  isConfigured(): boolean {
    return isAiFeatureFlagEnabled() && resolveGeminiApiKey().length > 0;
  }

  async generateReply(params: {
    systemInstruction: string;
    userPrompt: string;
    executeTool: ToolExecutor;
  }): Promise<{ text: string; toolsUsed: AiToolName[] }> {
    const apiKey = resolveGeminiApiKey();
    if (!apiKey) {
      throw new Error("GEMINI_API_KEY is not configured");
    }

    const timeoutParsed = Number(process.env.AI_REQUEST_TIMEOUT_MS);
    const timeoutMs =
      Number.isFinite(timeoutParsed) && timeoutParsed >= 500 ? timeoutParsed : 8_000;

    if (await aiTokenGuard.isModelCircuitOpen(this.modelName)) {
      throw new Error(`Circuit breaker open for ${this.modelName}`);
    }

    const globalLimit = Number(process.env.AI_DAILY_GLOBAL_TOKEN_LIMIT) || 200_000;
    const globalKey = `ai:tokens:global:${getUtcDateKey()}`;
    const usedRaw = await redisClient.getString(globalKey);
    if (usedRaw && Number(usedRaw) >= globalLimit) {
      throw new Error("Daily global AI token budget reached");
    }

    const ai = new GoogleGenAI({ apiKey });
    const toolsUsed: AiToolName[] = [];
    const contents: Content[] = [
      {
        role: "user",
        parts: [{ text: params.userPrompt }],
      },
    ];

    let totalTokensConsumed = 0;

    for (let round = 0; round < 3; round += 1) {
      let response;
      try {
        await aiTokenGuard.bumpStat("llm_calls");
        response = await ai.models.generateContent({
          model: this.modelName,
          contents,
          config: {
            systemInstruction: params.systemInstruction,
            tools: [{ functionDeclarations: GEMINI_TOOL_DECLARATIONS }],
            temperature: 0.2,
            maxOutputTokens: 320,
            thinkingConfig: {
              thinkingBudget: 0,
              includeThoughts: false,
            },
            abortSignal: AbortSignal.timeout(timeoutMs),
          },
        });
      } catch (err) {
        if (isQuotaOrTransientProviderError(err)) {
          await redisClient.setString(`ai:cb:${this.modelName}`, "1", 60);
        }
        throw err;
      }

      totalTokensConsumed +=
        response.usageMetadata?.totalTokenCount ?? 150;

      const functionCalls = response.functionCalls ?? [];
      if (functionCalls.length === 0) {
        if (totalTokensConsumed > 0) {
          await redisClient.incrByWithTtl(globalKey, totalTokensConsumed, 26 * 3600);
        }
        return {
          text: (response.text ?? "").trim(),
          toolsUsed,
        };
      }

      const modelContent = response.candidates?.[0]?.content;
      if (modelContent) {
        contents.push(modelContent);
      }

      const responseParts = [];
      for (const fc of functionCalls) {
        const toolName = fc.name as AiToolName;
        if (!toolsUsed.includes(toolName)) {
          toolsUsed.push(toolName);
        }
        const toolOutput = await params.executeTool(
          toolName,
          (fc.args as Record<string, unknown>) ?? {},
        );
        responseParts.push({
          functionResponse: {
            name: fc.name ?? toolName,
            id: fc.id,
            response: { result: toolOutput },
          },
        });
      }

      contents.push({
        role: "user",
        parts: responseParts,
      });
    }

    return { text: "", toolsUsed };
  }
}

function normalizeBullets(raw: string, executionRequested: boolean): string[] {
  const lines = raw
    .split(/\r?\n/)
    .map((l) => l.trim().replace(/^[-*•]\s*/, "").replace(/^\d+[.)]\s*/, "").trim())
    .filter((l) => l.length > 0);

  const bullets = lines.slice(0, 5);
  if (
    executionRequested &&
    !bullets.some((b) => /read-only|cannot (place|execute|cancel|submit)/i.test(b))
  ) {
    bullets.unshift(
      "Read-only AI Guide: I cannot execute, place, or cancel orders on your behalf.",
    );
  }
  return bullets.slice(0, 5);
}

export interface AiChatReply {
  bullets: string[];
  toolsUsed: AiToolName[];
  provider: string;
  model: string;
  readOnly: true;
  executionRefused: boolean;
}

export class AiService {
  private readonly adapter: AiLlmAdapter;

  constructor(adapter?: AiLlmAdapter) {
    this.adapter = adapter ?? new GeminiLlmAdapter();
  }

  getHealth() {
    return {
      provider: this.adapter.providerName,
      model: this.adapter.modelName,
      configured: this.adapter.isConfigured(),
      mode: "READ_ONLY_SUGGESTIONS" as const,
    };
  }

  async chat(
    input: AiChatRequestInput,
    userId?: string,
  ): Promise<AiChatReply> {
    const symbol = input.symbol.trim().toUpperCase();
    const resolvedScope: "DEMO" | "STANDARD" =
      input.scope ?? (symbol.endsWith("_VUSD") ? "DEMO" : "STANDARD");
    const executionRequested = EXECUTION_INTENT_REGEX.test(input.message);

    const hasCustomDraft = Boolean(
      input.orderDraft && (input.orderDraft.price || input.orderDraft.quantity),
    );
    const cacheableFaq = !userId && !hasCustomDraft && !input.guestContext;
    const faqCacheKey = cacheableFaq
      ? crypto
          .createHash("sha256")
          .update(`${symbol}:${input.interval}:${input.message.trim().toLowerCase()}`)
          .digest("hex")
          .slice(0, 24)
      : null;

    if (faqCacheKey) {
      const cachedReply = await redisCacheGet<AiChatReply>("ai_faq", faqCacheKey);
      if (cachedReply) {
        return cachedReply;
      }
    }

    const resolveGuestAvailForDraft = (side: "BUY" | "SELL"): string | undefined => {
      if (userId || !input.guestContext) return undefined;
      const [base = "BTC", quote = "VUSD"] = symbol.split("_");
      const assetKey = side === "BUY" ? quote : base;
      return input.guestContext.balances[assetKey]?.available ?? "0";
    };

    const executeTool: ToolExecutor = async (name, args) => {
      switch (name) {
        case "get_market_snapshot": {
          const targetSym =
            typeof args.symbol === "string" && args.symbol.trim()
              ? args.symbol
              : symbol;
          return (await getMarketSnapshotTool(targetSym)) ?? { error: "MARKET_NOT_FOUND" };
        }
        case "get_technical_signals": {
          const targetSym =
            typeof args.symbol === "string" && args.symbol.trim()
              ? args.symbol
              : symbol;
          const tf = (
            typeof args.interval === "string" ? args.interval : input.interval
          ) as CandleInterval;
          return (await getTechnicalSignalsTool(targetSym, tf)) ?? {
            error: "SIGNALS_UNAVAILABLE",
          };
        }
        case "get_account_context": {
          const targetScope =
            args.scope === "STANDARD" || args.scope === "DEMO"
              ? args.scope
              : resolvedScope;
          return getAccountContextTool({
            scope: targetScope,
            userId,
            guestSnapshot: input.guestContext,
          });
        }
        case "validate_order_idea": {
          const side = args.side === "SELL" ? "SELL" : (input.orderDraft?.side ?? "BUY");
          const price =
            typeof args.price === "string" && args.price.trim()
              ? args.price
              : (input.orderDraft?.price ?? "");
          const quantity =
            typeof args.quantity === "string" && args.quantity.trim()
              ? args.quantity
              : (input.orderDraft?.quantity ?? "");
          return validateOrderIdeaTool({
            symbol:
              typeof args.symbol === "string" && args.symbol.trim()
                ? args.symbol
                : symbol,
            side,
            price,
            quantity,
            userId,
            guestAvailable: resolveGuestAvailForDraft(side),
          });
        }
      }
    };

    if (this.adapter.isConfigured()) {
      try {
        const contextHint = [
          `Active market: ${symbol} (${input.interval}, scope=${resolvedScope}, auth=${userId ? "CONNECTED" : "GUEST_DUMMY"}).`,
          input.orderDraft && (input.orderDraft.price || input.orderDraft.quantity)
            ? `Current Order Ticket draft: side=${input.orderDraft.side}, price="${input.orderDraft.price}", quantity="${input.orderDraft.quantity}".`
            : "Order Ticket draft is currently empty.",
          `User question: ${input.message}`,
        ].join("\n");

        const llmRes = await this.adapter.generateReply({
          systemInstruction: SYSTEM_INSTRUCTION,
          userPrompt: contextHint,
          executeTool,
        });

        const bullets = normalizeBullets(llmRes.text, executionRequested);
        if (bullets.length > 0) {
          const reply: AiChatReply = {
            bullets,
            toolsUsed: llmRes.toolsUsed,
            provider: this.adapter.providerName,
            model: this.adapter.modelName,
            readOnly: true,
            executionRefused: executionRequested,
          };
          if (faqCacheKey) {
            void redisCacheSet("ai_faq", faqCacheKey, reply, 45);
          }
          return reply;
        }
      } catch (error) {
        console.warn(
          "[AiService] LLM call failed, falling back to deterministic read-only tool summary:",
          error instanceof Error ? error.message : error,
        );
      }
    }

    // Deterministic read-only fallback when Gemini key is absent or free quota is throttled
    return this.buildDeterministicFallback(input, symbol, resolvedScope, executionRequested, userId);
  }

  private async buildDeterministicFallback(
    input: AiChatRequestInput,
    symbol: string,
    scope: "DEMO" | "STANDARD",
    executionRequested: boolean,
    userId?: string,
  ): Promise<AiChatReply> {
    const lower = input.message.toLowerCase();
    const toolsUsed: AiToolName[] = [];
    const bullets: string[] = [];

    if (executionRequested) {
      bullets.push(
        "Read-only AI Guide: I never place, cancel, or execute orders—use the Order Ticket on the right.",
      );
    }

    if (lower.includes("limit") && lower.includes("market")) {
      const snap = await getMarketSnapshotTool(symbol);
      toolsUsed.push("get_market_snapshot");
      bullets.push(
        "Limit orders rest on the book at your chosen price or better, preserving price certainty.",
      );
      bullets.push(
        "Market orders cross top-of-book liquidity immediately for speed, paying the spread.",
      );
      if (snap?.midPrice) {
        bullets.push(
          `Live ${symbol} mid is ${snap.midPrice} (spread ${snap.spreadBps ?? "--"} bps, taker fee ${snap.filters.takerFeePct}%).`,
        );
      }
      return {
        bullets: bullets.slice(0, 5),
        toolsUsed,
        provider: "deterministic",
        model: "tool-engine",
        readOnly: true,
        executionRefused: executionRequested,
      };
    }

    if (lower.includes("valid") || lower.includes("size") || lower.includes("check")) {
      const draft = input.orderDraft;
      const snap = await getMarketSnapshotTool(symbol);
      toolsUsed.push("get_market_snapshot");

      if (draft && (draft.price || snap?.midPrice) && draft.quantity) {
        const side = draft.side;
        const [base = "BTC", quote = "VUSD"] = symbol.split("_");
        const guestAvail = !userId
          ? input.guestContext?.balances[side === "BUY" ? quote : base]?.available
          : undefined;
        const check = await validateOrderIdeaTool({
          symbol,
          side,
          price: draft.price || snap?.midPrice || "0",
          quantity: draft.quantity,
          userId,
          guestAvailable: guestAvail,
        });
        toolsUsed.push("validate_order_idea");
        bullets.push(
          check.valid
            ? `Order draft VALID: ${check.side} ${check.quantity} @ ${check.price} (${check.symbol}).`
            : `Order draft INVALID (${check.code}): ${check.reason}`,
        );
        if (check.requiredLock && check.lockedAsset) {
          bullets.push(
            `Required lock: ${check.requiredLock} ${check.lockedAsset} (est. fee ${check.estimatedFeeQuote ?? "0"} ${quote}).`,
          );
        }
      } else if (snap) {
        bullets.push(
          `Enter Price and Amount in the Order Ticket to validate against ${symbol} filters.`,
        );
        bullets.push(
          `${symbol} rules: tick ${snap.filters.tickSize}, step ${snap.filters.stepSize}, min qty ${snap.filters.minQty}, min notional ${snap.filters.minNotional}.`,
        );
      }
    }

    if (lower.includes("open order") || lower.includes("balance") || lower.includes("review")) {
      const acct = await getAccountContextTool({
        scope,
        userId,
        guestSnapshot: input.guestContext,
      });
      toolsUsed.push("get_account_context");
      const topBalances = acct.balances
        .slice(0, 3)
        .map((b) => `${b.available} ${b.symbol} (${b.locked} locked)`)
        .join(", ");
      bullets.push(
        `Account mode ${acct.mode}: ${topBalances || "0.00 balance (deposit Spot USDT to trade)"}.`,
      );
      bullets.push(
        acct.openOrdersCount > 0
          ? `You have ${acct.openOrdersCount} active open order(s) in ${acct.mode} scope.`
          : `No open orders in ${acct.mode} scope right now.`,
      );
    }

    if (bullets.length <= (executionRequested ? 1 : 0)) {
      const [snap, sig] = await Promise.all([
        getMarketSnapshotTool(symbol),
        getTechnicalSignalsTool(symbol, input.interval),
      ]);
      toolsUsed.push("get_market_snapshot", "get_technical_signals");

      if (snap) {
        bullets.push(
          `${symbol} mid: ${snap.midPrice ?? "--"} | spread: ${snap.spreadBps ?? "--"} bps | 24h: ${snap.change24hPct ? `${snap.change24hPct}%` : "--"}.`,
        );
        bullets.push(
          `Top-10 book depth: ${snap.top10BidBaseDepth} bids vs ${snap.top10AskBaseDepth} asks (imbalance ${snap.depthImbalancePct}%).`,
        );
      }
      if (sig && sig.rsi14) {
        bullets.push(
          `${input.interval} signals: EMA9 ${sig.ema9 ?? "--"} vs EMA21 ${sig.ema21 ?? "--"} (${sig.trendBias}), RSI(14) ${sig.rsi14} (${sig.rsiRegime}), ATR(14) ${sig.atr14 ?? "--"}.`,
        );
      }
      bullets.push(
        "Educational observation only—confirm tick/lot filters in the Order Ticket before trading.",
      );
    }

    return {
      bullets: bullets.slice(0, 5),
      toolsUsed,
      provider: "deterministic",
      model: "tool-engine",
      readOnly: true,
      executionRefused: executionRequested,
    };
  }
}

export const aiService = new AiService();

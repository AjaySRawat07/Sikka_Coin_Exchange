import { redisClient, type RedisConfigClient } from "../../config/redis.js";
import {
  estimateCharTokens,
  geminiTextProvider,
  isQuotaOrTransientProviderError,
  type AiTextProvider,
} from "./ai.provider.js";

const DAY_COUNTER_TTL_SECONDS = 26 * 60 * 60; // 26h
const CIRCUIT_BREAKER_TTL_SECONDS = 60;       // 60s

export type AiSourceKind = "llm" | "fallback";

export interface AiResponseMeta {
  source: AiSourceKind;
  cached: boolean;
  model?: string;
  generatedAt: string;
  expiresAt: string;
}

interface CachedEnvelope<T> {
  value: T;
  source: AiSourceKind;
  model?: string;
  generatedAt: string;
  expiresAt: string;
}

export interface GetOrComputeCachedParams<T> {
  key: string;
  ttlSeconds: number;
  lockTtlSeconds?: number;
  waitTimeoutMs?: number;
  pollIntervalMs?: number;
  compute: () => Promise<{ value: T; source: AiSourceKind; model?: string }>;
  fallback: () => T;
}

export interface GuardedLlmCallParams<T> {
  userId?: string;
  systemInstruction: string;
  prompt: string;
  maxOutputTokens?: number;
  validateAndParse: (rawText: string) => { valid: true; value: T } | { valid: false; reason: string };
  fallback: () => T;
}

export function getUtcDateKey(now = new Date()): string {
  return now.toISOString().slice(0, 10);
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export class AiTokenGuard {
  private readonly redis: RedisConfigClient;
  private readonly provider: AiTextProvider;
  private readonly nowFn: () => Date;

  constructor(options?: {
    redis?: RedisConfigClient;
    provider?: AiTextProvider;
    nowFn?: () => Date;
  }) {
    this.redis = options?.redis ?? redisClient;
    this.provider = options?.provider ?? geminiTextProvider;
    this.nowFn = options?.nowFn ?? (() => new Date());
  }

  private getGlobalDailyLimit(): number {
    const n = Number(process.env.AI_DAILY_GLOBAL_TOKEN_LIMIT);
    return Number.isFinite(n) && n > 0 ? Math.floor(n) : 200_000;
  }

  private getUserDailyLimit(): number {
    const n = Number(process.env.AI_DAILY_USER_TOKEN_LIMIT);
    return Number.isFinite(n) && n > 0 ? Math.floor(n) : 8_000;
  }

  private statKey(metric: "hits" | "misses" | "llm_calls" | "fallbacks" | "rejected_guardrail"): string {
    return `ai:stats:${getUtcDateKey(this.nowFn())}:${metric}`;
  }

  private globalTokensKey(): string {
    return `ai:tokens:global:${getUtcDateKey(this.nowFn())}`;
  }

  private userTokensKey(userId: string): string {
    return `ai:tokens:user:${userId}:${getUtcDateKey(this.nowFn())}`;
  }

  private circuitBreakerKey(model: string): string {
    return `ai:cb:${model}`;
  }

  async bumpStat(
    metric: "hits" | "misses" | "llm_calls" | "fallbacks" | "rejected_guardrail",
  ): Promise<void> {
    await this.redis.incrWithTtl(this.statKey(metric), DAY_COUNTER_TTL_SECONDS);
  }

  async isModelCircuitOpen(model: string): Promise<boolean> {
    const val = await this.redis.getString(this.circuitBreakerKey(model));
    return val === "1";
  }

  private async tripCircuitBreaker(model: string): Promise<void> {
    await this.redis.setString(
      this.circuitBreakerKey(model),
      "1",
      CIRCUIT_BREAKER_TTL_SECONDS,
    );
  }

  async getOrComputeCached<T>(
    params: GetOrComputeCachedParams<T>,
  ): Promise<{ value: T; aiMeta: AiResponseMeta }> {
    const {
      key,
      ttlSeconds,
      lockTtlSeconds = 15,
      waitTimeoutMs = 3_000,
      pollIntervalMs = 90,
      compute,
      fallback,
    } = params;

    const existing = await this.redis.getJson<CachedEnvelope<T>>(key);
    if (existing && existing.value !== undefined) {
      await this.bumpStat("hits");
      return {
        value: existing.value,
        aiMeta: {
          source: existing.source,
          cached: true,
          ...(existing.model ? { model: existing.model } : {}),
          generatedAt: existing.generatedAt,
          expiresAt: existing.expiresAt,
        },
      };
    }

    await this.bumpStat("misses");

    const now = this.nowFn();
    const makeDates = () => {
      const gen = this.nowFn();
      return {
        generatedAt: gen.toISOString(),
        expiresAt: new Date(gen.getTime() + ttlSeconds * 1_000).toISOString(),
      };
    };

    if (!this.redis.isConnected()) {
      const computed = await compute();
      const dates = makeDates();
      return {
        value: computed.value,
        aiMeta: {
          source: computed.source,
          cached: false,
          ...(computed.model ? { model: computed.model } : {}),
          ...dates,
        },
      };
    }

    const lockKey = `${key}:lock`;
    const lockAttempt = await this.redis.tryAcquireLock(lockKey, lockTtlSeconds);

    if (lockAttempt.status === "unavailable") {
      const computed = await compute();
      const dates = makeDates();
      return {
        value: computed.value,
        aiMeta: {
          source: computed.source,
          cached: false,
          ...(computed.model ? { model: computed.model } : {}),
          ...dates,
        },
      };
    }

    if (lockAttempt.status === "acquired") {
      try {
        const computed = await compute();
        const dates = makeDates();
        const envelope: CachedEnvelope<T> = {
          value: computed.value,
          source: computed.source,
          ...(computed.model ? { model: computed.model } : {}),
          ...dates,
        };
        await this.redis.setJson(key, envelope, ttlSeconds);
        return {
          value: computed.value,
          aiMeta: {
            source: computed.source,
            cached: false,
            ...(computed.model ? { model: computed.model } : {}),
            ...dates,
          },
        };
      } finally {
        await this.redis.releaseLock(lockKey, lockAttempt.token);
      }
    }

    // Single-flight waiter: poll cache briefly while lock holder computes
    const deadline = Date.now() + waitTimeoutMs;
    while (Date.now() < deadline) {
      await sleep(pollIntervalMs);
      const populated = await this.redis.getJson<CachedEnvelope<T>>(key);
      if (populated && populated.value !== undefined) {
        await this.bumpStat("hits");
        return {
          value: populated.value,
          aiMeta: {
            source: populated.source,
            cached: true,
            ...(populated.model ? { model: populated.model } : {}),
            generatedAt: populated.generatedAt,
            expiresAt: populated.expiresAt,
          },
        };
      }
    }

    await this.bumpStat("fallbacks");
    return {
      value: fallback(),
      aiMeta: {
        source: "fallback",
        cached: false,
        generatedAt: now.toISOString(),
        expiresAt: new Date(now.getTime() + ttlSeconds * 1_000).toISOString(),
      },
    };
  }

  async runGuardedLlm<T>(
    params: GuardedLlmCallParams<T>,
  ): Promise<{ value: T; source: AiSourceKind; model?: string }> {
    if (!this.provider.isEnabled()) {
      await this.bumpStat("fallbacks");
      return { value: params.fallback(), source: "fallback" };
    }

    const maxOut = params.maxOutputTokens ?? 220;
    const estimated =
      estimateCharTokens(params.systemInstruction, params.prompt) + maxOut;

    const globalLimit = this.getGlobalDailyLimit();
    const userLimit = this.getUserDailyLimit();
    const globalKey = this.globalTokensKey();
    const userKey = params.userId ? this.userTokensKey(params.userId) : null;

    // Reserve estimated tokens atomically before calling Gemini
    let reservedGlobal = false;
    let reservedUser = false;

    if (this.redis.isConnected()) {
      const nextGlobal = await this.redis.incrByWithTtl(
        globalKey,
        estimated,
        DAY_COUNTER_TTL_SECONDS,
      );
      if (nextGlobal !== null) {
        reservedGlobal = true;
        if (nextGlobal > globalLimit) {
          await this.redis.incrByWithTtl(globalKey, -estimated, DAY_COUNTER_TTL_SECONDS);
          await this.bumpStat("fallbacks");
          return { value: params.fallback(), source: "fallback" };
        }
      }

      if (userKey) {
        const nextUser = await this.redis.incrByWithTtl(
          userKey,
          estimated,
          DAY_COUNTER_TTL_SECONDS,
        );
        if (nextUser !== null) {
          reservedUser = true;
          if (nextUser > userLimit) {
            await this.redis.incrByWithTtl(userKey, -estimated, DAY_COUNTER_TTL_SECONDS);
            if (reservedGlobal) {
              await this.redis.incrByWithTtl(globalKey, -estimated, DAY_COUNTER_TTL_SECONDS);
            }
            await this.bumpStat("fallbacks");
            return { value: params.fallback(), source: "fallback" };
          }
        }
      }
    }

    const reconcileBudget = async (actualUsed: number) => {
      const delta = actualUsed - estimated;
      if (delta === 0) return;
      if (reservedGlobal) {
        await this.redis.incrByWithTtl(globalKey, delta, DAY_COUNTER_TTL_SECONDS);
      }
      if (reservedUser && userKey) {
        await this.redis.incrByWithTtl(userKey, delta, DAY_COUNTER_TTL_SECONDS);
      }
    };

    const primary = this.provider.getPrimaryModel();
    const fallbackModel = this.provider.getFallbackModel();
    const candidates: string[] = [];

    if (!(await this.isModelCircuitOpen(primary))) {
      candidates.push(primary);
    }
    if (fallbackModel !== primary && !(await this.isModelCircuitOpen(fallbackModel))) {
      candidates.push(fallbackModel);
    }

    if (candidates.length === 0) {
      await reconcileBudget(0);
      await this.bumpStat("fallbacks");
      return { value: params.fallback(), source: "fallback" };
    }

    let consumedTokens = 0;

    for (let idx = 0; idx < candidates.length; idx += 1) {
      const model = candidates[idx]!;
      try {
        await this.bumpStat("llm_calls");
        const result = await this.provider.generate({
          model,
          systemInstruction: params.systemInstruction,
          prompt: params.prompt,
          maxOutputTokens: maxOut,
        });
        consumedTokens += result.tokensUsed;

        const checked = params.validateAndParse(result.text);
        if (!checked.valid) {
          await reconcileBudget(consumedTokens);
          await this.bumpStat("rejected_guardrail");
          await this.bumpStat("fallbacks");
          return { value: params.fallback(), source: "fallback" };
        }

        await reconcileBudget(consumedTokens);
        return {
          value: checked.value,
          source: "llm",
          model: result.model,
        };
      } catch (err) {
        if (isQuotaOrTransientProviderError(err)) {
          await this.tripCircuitBreaker(model);
          continue;
        }
        break;
      }
    }

    await reconcileBudget(consumedTokens);
    await this.bumpStat("fallbacks");
    return { value: params.fallback(), source: "fallback" };
  }

  async getHealthSnapshot() {
    const primaryModel = this.provider.getPrimaryModel();
    const fallbackModel = this.provider.getFallbackModel();
    const readInt = async (key: string): Promise<number> => {
      const raw = await this.redis.getString(key);
      const parsed = raw ? Number(raw) : 0;
      return Number.isFinite(parsed) && parsed > 0 ? Math.floor(parsed) : 0;
    };

    const [
      primaryOpen,
      fallbackOpen,
      tokensUsedGlobal,
      cacheHits,
      cacheMisses,
      llmCalls,
      fallbacks,
      rejectedGuardrails,
    ] = await Promise.all([
      this.isModelCircuitOpen(primaryModel),
      this.isModelCircuitOpen(fallbackModel),
      readInt(this.globalTokensKey()),
      readInt(this.statKey("hits")),
      readInt(this.statKey("misses")),
      readInt(this.statKey("llm_calls")),
      readInt(this.statKey("fallbacks")),
      readInt(this.statKey("rejected_guardrail")),
    ]);

    return {
      enabled: this.provider.isEnabled(),
      redisConnected: this.redis.isConnected(),
      primaryModel,
      fallbackModel,
      circuitBreakers: {
        [primaryModel]: primaryOpen ? "OPEN" : "CLOSED",
        [fallbackModel]: fallbackOpen ? "OPEN" : "CLOSED",
      },
      today: {
        tokensUsedGlobal,
        globalLimit: this.getGlobalDailyLimit(),
        cacheHits,
        cacheMisses,
        llmCalls,
        fallbacks,
        rejectedGuardrails,
      },
    };
  }
}

export const aiTokenGuard = new AiTokenGuard();

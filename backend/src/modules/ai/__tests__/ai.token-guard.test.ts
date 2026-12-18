import { describe, it, expect, vi } from "vitest";
import { RedisConfigClient, type RedisLikeDriver } from "../../../config/redis.js";
import type { AiTextProvider } from "../ai.provider.js";
import { AiTokenGuard } from "../ai.token-guard.js";

function createTestRedisClient() {
  const store = new Map<string, string>();
  const driver: RedisLikeDriver = {
    status: "ready",
    async get(key) {
      return store.get(key) ?? null;
    },
    async set(key, value, ...args) {
      const upper = args.map((a) => String(a).toUpperCase());
      if (upper.includes("NX") && store.has(key)) return null;
      store.set(key, value);
      return "OK";
    },
    async eval(script, _numKeys, ...args) {
      const key = String(args[0]);
      if (script.includes("DEL")) {
        if (store.get(key) === String(args[1])) {
          store.delete(key);
          return 1;
        }
        return 0;
      }
      const next = (Number(store.get(key) ?? "0") || 0) + Number(args[1]);
      store.set(key, String(next));
      return next;
    },
    async call() {
      return "OK";
    },
    async quit() {
      return "OK";
    },
    disconnect() {},
  };

  return { client: new RedisConfigClient(driver), store };
}

describe("AiTokenGuard — Budgets & 60s Model Circuit Breaker", () => {
  it("short-circuits to deterministic fallback before calling Gemini when global or user token limit is exceeded", async () => {
    vi.stubEnv("AI_DAILY_GLOBAL_TOKEN_LIMIT", "500");
    vi.stubEnv("AI_DAILY_USER_TOKEN_LIMIT", "150");

    const { client } = createTestRedisClient();
    const generateMock = vi.fn().mockResolvedValue({
      text: "Grounded metric line",
      model: "gemini-3.8-flash",
      tokensUsed: 120,
    });

    const provider: AiTextProvider = {
      isEnabled: () => true,
      getPrimaryModel: () => "gemini-3.8-flash",
      getFallbackModel: () => "gemini-3.1-flash-lite",
      generate: generateMock,
    };

    const guard = new AiTokenGuard({
      redis: client,
      provider,
      nowFn: () => new Date("2026-12-18T12:00:00Z"),
    });

    // First call fits under 150-token user budget (maxOutputTokens=60 + tiny prompt)
    const first = await guard.runGuardedLlm({
      userId: "user-1",
      systemInstruction: "Short",
      prompt: "Data",
      maxOutputTokens: 60,
      validateAndParse: (t) => ({ valid: true, value: t }),
      fallback: () => "fallback-1",
    });
    expect(first.source).toBe("llm");
    expect(generateMock).toHaveBeenCalledTimes(1);

    // Second call for user-1 exceeds 150-token daily user budget -> 0 additional provider calls
    const second = await guard.runGuardedLlm({
      userId: "user-1",
      systemInstruction: "Short",
      prompt: "Data",
      maxOutputTokens: 60,
      validateAndParse: (t) => ({ valid: true, value: t }),
      fallback: () => "fallback-budget-cap",
    });
    expect(second.source).toBe("fallback");
    expect(second.value).toBe("fallback-budget-cap");
    expect(generateMock).toHaveBeenCalledTimes(1);

    vi.unstubAllEnvs();
  });

  it("trips 60s circuit breaker on 429 and retries once on AI_FALLBACK_MODEL", async () => {
    const { client, store } = createTestRedisClient();
    const generateMock = vi
      .fn()
      .mockRejectedValueOnce(Object.assign(new Error("429 RESOURCE_EXHAUSTED"), { status: 429 }))
      .mockResolvedValueOnce({
        text: "Fallback model response",
        model: "gemini-3.1-flash-lite",
        tokensUsed: 95,
      });

    const provider: AiTextProvider = {
      isEnabled: () => true,
      getPrimaryModel: () => "gemini-3.8-flash",
      getFallbackModel: () => "gemini-3.1-flash-lite",
      generate: generateMock,
    };

    const guard = new AiTokenGuard({
      redis: client,
      provider,
      nowFn: () => new Date("2026-12-18T12:00:00Z"),
    });

    const res = await guard.runGuardedLlm({
      systemInstruction: "Brief",
      prompt: "Snapshot",
      maxOutputTokens: 80,
      validateAndParse: (t) => ({ valid: true, value: t }),
      fallback: () => "deterministic",
    });

    expect(res.source).toBe("llm");
    expect(res.model).toBe("gemini-3.1-flash-lite");
    expect(store.get("ai:cb:gemini-3.8-flash")).toBe("1");
    expect(store.get("ai:tokens:global:2026-12-18")).toBe("95");
    expect(store.get("ai:stats:2026-12-18:llm_calls")).toBe("2");
  });
});

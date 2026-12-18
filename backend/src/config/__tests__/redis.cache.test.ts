import { describe, it, expect } from "vitest";
import { RedisConfigClient, type RedisLikeDriver } from "../redis.js";
import { AiTokenGuard } from "../../modules/ai/ai.token-guard.js";

class InMemoryRedisDriver implements RedisLikeDriver {
  status = "ready";
  shouldThrow = false;
  readonly store = new Map<string, { value: string; expiresAt: number | null }>();

  private checkAlive(key: string): string | null {
    if (this.shouldThrow) throw new Error("Redis socket closed");
    const item = this.store.get(key);
    if (!item) return null;
    if (item.expiresAt !== null && Date.now() >= item.expiresAt) {
      this.store.delete(key);
      return null;
    }
    return item.value;
  }

  async get(key: string): Promise<string | null> {
    return this.checkAlive(key);
  }

  async set(key: string, value: string, ...args: Array<string | number>): Promise<unknown> {
    if (this.shouldThrow) throw new Error("Redis socket closed");
    const upper = args.map((a) => String(a).toUpperCase());
    const hasNx = upper.includes("NX");
    if (hasNx && this.checkAlive(key) !== null) {
      return null;
    }
    const exIdx = upper.indexOf("EX");
    const ttlSec = exIdx >= 0 ? Number(args[exIdx + 1]) : null;
    const expiresAt = ttlSec ? Date.now() + ttlSec * 1_000 : null;
    this.store.set(key, { value, expiresAt });
    return "OK";
  }

  async eval(script: string, _numKeys: number, ...args: Array<string | number>): Promise<unknown> {
    if (this.shouldThrow) throw new Error("Redis socket closed");
    const key = String(args[0]);
    if (script.includes("DEL")) {
      const token = String(args[1]);
      if (this.checkAlive(key) === token) {
        this.store.delete(key);
        return 1;
      }
      return 0;
    }
    const delta = Number(args[1]);
    const ttlSec = Number(args[2]);
    const curRaw = this.checkAlive(key);
    const existingEntry = this.store.get(key);
    const nextVal = (curRaw ? Number(curRaw) : 0) + delta;
    const expiresAt = existingEntry?.expiresAt ?? Date.now() + ttlSec * 1_000;
    this.store.set(key, { value: String(nextVal), expiresAt });
    return nextVal;
  }

  async call(command: string, ...args: Array<string | number>): Promise<unknown> {
    if (command.toUpperCase() === "GET") return this.get(String(args[0]));
    return "OK";
  }

  async quit(): Promise<unknown> {
    this.status = "end";
    return "OK";
  }

  disconnect(): void {
    this.status = "end";
  }
}

describe("RedisConfigClient & Single-Flight Cache Locking", () => {
  it("handles JSON cache miss -> set -> hit and enforces token-owned Lua lock release", async () => {
    const driver = new InMemoryRedisDriver();
    const client = new RedisConfigClient(driver);

    expect(await client.getJson("ai:test:1")).toBeNull();
    expect(await client.setJson("ai:test:1", { hello: "sikka" }, 60)).toBe(true);
    expect(await client.getJson<{ hello: string }>("ai:test:1")).toEqual({
      hello: "sikka",
    });

    const lockToken = await client.acquireLock("ai:lock:1", 15);
    expect(lockToken).toBeTruthy();
    // Second concurrent lock attempt fails while held
    expect(await client.acquireLock("ai:lock:1", 15)).toBeNull();
    // Non-owner token cannot delete lock
    expect(await client.releaseLock("ai:lock:1", "wrong-owner-token")).toBe(false);
    // True owner releases lock cleanly
    expect(await client.releaseLock("ai:lock:1", lockToken!)).toBe(true);
    expect(await client.acquireLock("ai:lock:1", 15)).toBeTruthy();
  });

  it("prevents duplicate concurrent compute() calls via single-flight lock", async () => {
    const driver = new InMemoryRedisDriver();
    const client = new RedisConfigClient(driver);
    const guard = new AiTokenGuard({ redis: client });

    let computeCount = 0;
    const runSingleFlight = () =>
      guard.getOrComputeCached({
        key: "ai:market-brief:BTCUSDT:100",
        ttlSeconds: 900,
        pollIntervalMs: 15,
        fallback: () => "fallback-brief",
        compute: async () => {
          computeCount += 1;
          await new Promise((r) => setTimeout(r, 45));
          return { value: "24h +2.1% · Spread 1.8 bps", source: "llm" };
        },
      });

    const results = await Promise.all(Array.from({ length: 8 }, () => runSingleFlight()));
    expect(computeCount).toBe(1);
    for (const res of results) {
      expect(res.value).toBe("24h +2.1% · Spread 1.8 bps");
    }
    expect(results.filter((r) => r.aiMeta.cached).length).toBe(7);
  });

  it("degrades gracefully without throwing when Redis throws errors", async () => {
    const driver = new InMemoryRedisDriver();
    driver.shouldThrow = true;
    const client = new RedisConfigClient(driver);
    const guard = new AiTokenGuard({ redis: client });

    expect(await client.getJson("broken")).toBeNull();
    expect(await client.setJson("broken", { a: 1 }, 60)).toBe(false);

    const res = await guard.getOrComputeCached({
      key: "ai:broken",
      ttlSeconds: 60,
      fallback: () => "safe-deterministic-fallback",
      compute: async () => ({ value: "computed-ok", source: "fallback" }),
    });
    expect(res.value).toBe("computed-ok");
    expect(res.aiMeta.cached).toBe(false);
  });
});

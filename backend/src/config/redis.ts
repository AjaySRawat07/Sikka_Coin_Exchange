import crypto from "node:crypto";
import { Redis } from "ioredis";
import { logger } from "../infra/logger.js";

const RELEASE_LOCK_LUA = `
if redis.call("GET", KEYS[1]) == ARGV[1] then
  return redis.call("DEL", KEYS[1])
else
  return 0
end
`;

const INCR_BY_WITH_TTL_LUA = `
local current = redis.call("INCRBY", KEYS[1], ARGV[1])
if redis.call("TTL", KEYS[1]) < 0 then
  redis.call("EXPIRE", KEYS[1], ARGV[2])
end
return current
`;

export interface RedisLikeDriver {
  readonly status: string;
  get(key: string): Promise<string | null>;
  set(key: string, value: string, ...args: Array<string | number>): Promise<unknown>;
  eval(script: string, numKeys: number, ...args: Array<string | number>): Promise<unknown>;
  call(command: string, ...args: Array<string | number>): Promise<unknown>;
  quit(): Promise<unknown>;
  disconnect(): void;
}

export class RedisConfigClient {
  private client: RedisLikeDriver | null = null;
  private initialized = false;
  private lastWarnAt = 0;
  private readonly injectedDriver?: RedisLikeDriver;

  constructor(driver?: RedisLikeDriver) {
    this.injectedDriver = driver;
  }

  private getDriver(): RedisLikeDriver | null {
    if (this.injectedDriver) {
      return this.injectedDriver;
    }

    if (
      process.env.NODE_ENV === "test" &&
      process.env.ENABLE_REDIS_IN_TEST !== "true"
    ) {
      return null;
    }

    const url = process.env.REDIS_URL?.trim();
    if (!url) {
      return null;
    }

    if (!this.initialized) {
      this.initialized = true;
      const instance = new Redis(url, {
        protocol: 2,
        connectTimeout: 1_200,
        maxRetriesPerRequest: 1,
        enableOfflineQueue: false,
        lazyConnect: true,
        retryStrategy: (times) => Math.min(times * 500, 10_000),
      });

      instance.on("error", (err) => {
        const now = Date.now();
        if (now - this.lastWarnAt > 15_000) {
          this.lastWarnAt = now;
          logger.warn({ err: err.message }, "Redis client connection error");
        }
      });

      void instance.connect().catch(() => {
        // Handled via error listener + fast-fail offline queue disabled
      });

      this.client = instance as unknown as RedisLikeDriver;
    }

    return this.client;
  }

  isConnected(): boolean {
    const driver = this.getDriver();
    return Boolean(driver && driver.status === "ready");
  }

  getRawDriver(): RedisLikeDriver | null {
    const driver = this.getDriver();
    return driver && driver.status === "ready" ? driver : null;
  }

  async getString(key: string): Promise<string | null> {
    const driver = this.getRawDriver();
    if (!driver) return null;
    try {
      return await driver.get(key);
    } catch {
      return null;
    }
  }

  async setString(key: string, value: string, ttlSeconds: number): Promise<boolean> {
    const driver = this.getRawDriver();
    if (!driver || ttlSeconds <= 0) return false;
    try {
      const res = await driver.set(key, value, "EX", Math.max(1, Math.floor(ttlSeconds)));
      return res === "OK";
    } catch {
      return false;
    }
  }

  async getJson<T>(key: string): Promise<T | null> {
    const raw = await this.getString(key);
    if (!raw) return null;
    try {
      return JSON.parse(raw) as T;
    } catch {
      return null;
    }
  }

  async setJson(key: string, value: unknown, ttlSeconds: number): Promise<boolean> {
    try {
      return await this.setString(key, JSON.stringify(value), ttlSeconds);
    } catch {
      return false;
    }
  }

  async acquireLock(lockKey: string, ttlSeconds = 15): Promise<string | null> {
    const res = await this.tryAcquireLock(lockKey, ttlSeconds);
    return res.status === "acquired" ? res.token : null;
  }

  async tryAcquireLock(
    lockKey: string,
    ttlSeconds = 15,
  ): Promise<
    | { status: "acquired"; token: string }
    | { status: "contended" }
    | { status: "unavailable" }
  > {
    const driver = this.getRawDriver();
    if (!driver) return { status: "unavailable" };
    const token = crypto.randomUUID();
    try {
      const res = await driver.set(
        lockKey,
        token,
        "EX",
        Math.max(1, Math.floor(ttlSeconds)),
        "NX",
      );
      return res === "OK" ? { status: "acquired", token } : { status: "contended" };
    } catch {
      return { status: "unavailable" };
    }
  }

  async releaseLock(lockKey: string, token: string): Promise<boolean> {
    const driver = this.getRawDriver();
    if (!driver || !token) return false;
    try {
      const deleted = await driver.eval(RELEASE_LOCK_LUA, 1, lockKey, token);
      return Number(deleted) === 1;
    } catch {
      return false;
    }
  }

  async incrByWithTtl(
    key: string,
    delta: number,
    ttlSeconds: number,
  ): Promise<number | null> {
    const driver = this.getRawDriver();
    if (!driver) return null;
    try {
      const next = await driver.eval(
        INCR_BY_WITH_TTL_LUA,
        1,
        key,
        Math.trunc(delta),
        Math.max(1, Math.floor(ttlSeconds)),
      );
      return Number(next);
    } catch {
      return null;
    }
  }

  async incrWithTtl(key: string, ttlSeconds: number): Promise<number | null> {
    return this.incrByWithTtl(key, 1, ttlSeconds);
  }

  async disconnect(): Promise<void> {
    const active = this.injectedDriver ?? this.client;
    this.client = null;
    this.initialized = false;
    if (!active) return;
    try {
      await active.quit();
    } catch {
      active.disconnect();
    }
  }
}

export const redisClient = new RedisConfigClient();

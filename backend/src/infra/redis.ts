import crypto from "node:crypto";
import { Redis } from "ioredis";
import { RedisStore } from "rate-limit-redis";
import type { Store as RateLimitStore } from "express-rate-limit";
import type { RealtimeEventBus } from "../modules/realtime/event-bus.js";
import type { RealtimeEventMap } from "../modules/realtime/realtime.types.js";
import { logger } from "./logger.js";
import { redisCacheHitsTotal, redisCacheMissesTotal } from "./metrics.js";

const PUBSUB_CHANNEL = "sikka:realtime:events:v1";
const INSTANCE_ID = crypto.randomUUID();

let primaryClient: Redis | null = null;
let pubClient: Redis | null = null;
let subClient: Redis | null = null;

function isRedisEnabled(): boolean {
  if (process.env.NODE_ENV === "test" && process.env.ENABLE_REDIS_IN_TEST !== "true") {
    return false;
  }
  return Boolean(process.env.REDIS_URL && process.env.REDIS_URL.trim().length > 0);
}

export function getRedisClient(): Redis | null {
  if (!isRedisEnabled()) {
    return null;
  }

  if (!primaryClient) {
    const url = process.env.REDIS_URL!.trim();
    primaryClient = new Redis(url, {
      maxRetriesPerRequest: 1,
      enableOfflineQueue: false,
      lazyConnect: true,
      retryStrategy: (times) => Math.min(times * 250, 5_000),
    });

    primaryClient.on("error", (err) => {
      logger.warn({ err: err.message }, "Redis client warning");
    });

    void primaryClient.connect().catch((err: unknown) => {
      logger.warn(
        { err: err instanceof Error ? err.message : String(err) },
        "Initial Redis connection deferred; operating with local fallback",
      );
    });
  }

  return primaryClient;
}

export async function redisCacheGet<T>(
  cacheNamespace: "klines" | "ai_faq",
  key: string,
): Promise<T | null> {
  const client = getRedisClient();
  if (!client || client.status !== "ready") {
    return null;
  }

  try {
    const raw = await client.get(`sikka:cache:${cacheNamespace}:${key}`);
    if (!raw) {
      redisCacheMissesTotal.inc({ cache: cacheNamespace });
      return null;
    }
    redisCacheHitsTotal.inc({ cache: cacheNamespace });
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

export async function redisCacheSet(
  cacheNamespace: "klines" | "ai_faq",
  key: string,
  value: unknown,
  ttlSeconds: number,
): Promise<void> {
  const client = getRedisClient();
  if (!client || client.status !== "ready" || ttlSeconds <= 0) {
    return;
  }

  try {
    await client.set(
      `sikka:cache:${cacheNamespace}:${key}`,
      JSON.stringify(value),
      "EX",
      Math.max(1, Math.floor(ttlSeconds)),
    );
  } catch {
    // Non-fatal: in-memory cache still serves requests
  }
}

export function createDistributedRateLimitStore(
  prefix: string,
): RateLimitStore | undefined {
  if (!isRedisEnabled()) {
    return undefined;
  }

  const url = process.env.REDIS_URL!.trim();
  const rlClient = new Redis(url, {
    maxRetriesPerRequest: 2,
    enableOfflineQueue: true,
    retryStrategy: (times) => Math.min(times * 250, 5_000),
  });
  rlClient.on("error", () => {
    // Handled via passOnStoreError in express-rate-limit
  });

  return new RedisStore({
    prefix: `sikka:rl:${prefix}:`,
    sendCommand: (...args: string[]) =>
      rlClient.call(args[0]!, ...args.slice(1)) as Promise<number | string>,
  });
}

interface BridgedEnvelope<K extends keyof RealtimeEventMap = keyof RealtimeEventMap> {
  originId: string;
  event: K;
  payload: RealtimeEventMap[K];
}

export async function attachRedisEventBusBridge(
  bus: RealtimeEventBus,
): Promise<() => Promise<void>> {
  if (!isRedisEnabled()) {
    return async () => {};
  }

  const url = process.env.REDIS_URL!.trim();
  pubClient = new Redis(url, {
    maxRetriesPerRequest: 1,
    enableOfflineQueue: false,
    lazyConnect: true,
    retryStrategy: (times) => Math.min(times * 300, 5_000),
  });
  subClient = new Redis(url, {
    maxRetriesPerRequest: null,
    lazyConnect: true,
    retryStrategy: (times) => Math.min(times * 300, 5_000),
  });

  pubClient.on("error", (err) =>
    logger.warn({ err: err.message }, "Redis Pub warning"),
  );
  subClient.on("error", (err) =>
    logger.warn({ err: err.message }, "Redis Sub warning"),
  );

  try {
    await Promise.all([pubClient.connect(), subClient.connect()]);
    await subClient.subscribe(PUBSUB_CHANNEL);
  } catch (err) {
    logger.warn(
      { err: err instanceof Error ? err.message : String(err) },
      "Redis Pub/Sub bridge unavailable at boot; using local in-process bus",
    );
    return async () => {};
  }

  subClient.on("message", (channel, rawMessage) => {
    if (channel !== PUBSUB_CHANNEL) return;
    try {
      const parsed = JSON.parse(rawMessage) as BridgedEnvelope;
      if (!parsed || parsed.originId === INSTANCE_ID) {
        return;
      }
      bus.publishFromBridge(parsed.event, parsed.payload);
    } catch {
      // Ignore malformed cross-node frames
    }
  });

  const detachOutbound = bus.setOutboundBridge((event, payload) => {
    if (!pubClient || pubClient.status !== "ready") return;
    const envelope: BridgedEnvelope = {
      originId: INSTANCE_ID,
      event,
      payload,
    };
    void pubClient.publish(PUBSUB_CHANNEL, JSON.stringify(envelope)).catch(() => {});
  });

  logger.info({ instanceId: INSTANCE_ID }, "Redis Pub/Sub WebSocket bridge active");

  return async () => {
    detachOutbound();
    await Promise.allSettled([
      subClient?.quit(),
      pubClient?.quit(),
    ]);
    subClient = null;
    pubClient = null;
  };
}

export async function getRedisHealth(): Promise<{
  configured: boolean;
  status: string;
}> {
  if (!isRedisEnabled()) {
    return { configured: false, status: "disabled" };
  }
  const client = getRedisClient();
  if (!client) {
    return { configured: false, status: "disabled" };
  }
  if (client.status !== "ready") {
    return { configured: true, status: client.status };
  }
  try {
    const pong = await client.ping();
    return { configured: true, status: pong === "PONG" ? "connected" : client.status };
  } catch {
    return { configured: true, status: "unreachable" };
  }
}

export async function closeRedis(): Promise<void> {
  await Promise.allSettled([
    primaryClient?.quit(),
    pubClient?.quit(),
    subClient?.quit(),
  ]);
  primaryClient = null;
  pubClient = null;
  subClient = null;
}

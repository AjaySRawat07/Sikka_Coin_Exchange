import rateLimit, { ipKeyGenerator, type Store } from "express-rate-limit";
import { RedisStore, type RedisReply } from "rate-limit-redis";
import type { Request } from "express";
import { redisClient } from "../../config/redis.js";
import { logger } from "../../infra/logger.js";

let warnedMemoryFallback = false;

function buildStoreIfConnected(prefix: string): Store | undefined {
  const driver = redisClient.getRawDriver();
  if (!driver) {
    if (
      !warnedMemoryFallback &&
      process.env.NODE_ENV !== "test" &&
      Boolean(process.env.REDIS_URL?.trim())
    ) {
      warnedMemoryFallback = true;
      logger.warn(
        "AI rate limiters falling back to in-memory store (Redis unavailable at boot)",
      );
    }
    return undefined;
  }

  return new RedisStore({
    prefix: `ai:rl:${prefix}:`,
    sendCommand: (command: string, ...args: string[]) =>
      driver.call(command, ...args) as Promise<RedisReply>,
  });
}

function userOrIpKey(prefix: string) {
  return (req: Request): string => {
    if (req.auth?.userId) {
      return `${prefix}:u:${req.auth.userId}`;
    }
    return `${prefix}:ip:${ipKeyGenerator(req.ip ?? "127.0.0.1")}`;
  };
}

function makeAiLimiter(opts: {
  prefix: string;
  windowMs: number;
  limit: number;
  byUser: boolean;
  message: string;
}) {
  const store = buildStoreIfConnected(opts.prefix);
  return rateLimit({
    windowMs: opts.windowMs,
    limit: opts.limit,
    statusCode: 429,
    standardHeaders: "draft-8",
    legacyHeaders: false,
    passOnStoreError: true,
    ...(store ? { store } : {}),
    keyGenerator: opts.byUser
      ? userOrIpKey(opts.prefix)
      : (req) => `${opts.prefix}:ip:${ipKeyGenerator(req.ip ?? "127.0.0.1")}`,
    handler: (_req, res) => {
      res.status(429).json({
        success: false,
        code: "RATE_LIMIT_EXCEEDED",
        message: opts.message,
      });
    },
  });
}

// Spot 1: Public cached market brief (60 req / min / IP)
export const marketBriefRateLimiter = makeAiLimiter({
  prefix: "brief-1m",
  windowMs: 60 * 1_000,
  limit: 60,
  byUser: false,
  message: "Too many market brief requests. Please wait a minute.",
});

// Spot 2: Order Ticket check (10 req / min AND 40 req / day per userId)
export const orderCheckMinuteLimiter = makeAiLimiter({
  prefix: "order-check-1m",
  windowMs: 60 * 1_000,
  limit: 10,
  byUser: true,
  message: "Order check limit reached (10/min). Please pause briefly.",
});

export const orderCheckDailyLimiter = makeAiLimiter({
  prefix: "order-check-1d",
  windowMs: 24 * 60 * 60 * 1_000,
  limit: 40,
  byUser: true,
  message: "Daily order check quota reached (40/day).",
});

// Spot 3: Behavior coach (5 req / hour AND 15 req / day per userId)
export const behaviorCoachHourlyLimiter = makeAiLimiter({
  prefix: "coach-1h",
  windowMs: 60 * 60 * 1_000,
  limit: 5,
  byUser: true,
  message: "Behavior coach limit reached (5/hour).",
});

export const behaviorCoachDailyLimiter = makeAiLimiter({
  prefix: "coach-1d",
  windowMs: 24 * 60 * 60 * 1_000,
  limit: 15,
  byUser: true,
  message: "Daily behavior coach quota reached (15/day).",
});

import rateLimit from "express-rate-limit";
import { createDistributedRateLimitStore } from "../infra/redis.js";

export function createFinancialRateLimiter(options?: { windowMs?: number; max?: number }) {
  const store = createDistributedRateLimitStore("financial");
  return rateLimit({
    windowMs: options?.windowMs ?? 60 * 1000,
    limit: options?.max ?? 120,
    statusCode: 429,
    standardHeaders: "draft-7",
    legacyHeaders: false,
    passOnStoreError: true,
    ...(store ? { store } : {}),
    skip: () => process.env.NODE_ENV === "test",
    handler: (_req, res) => {
      res.status(429).json({
        success: false,
        code: "RATE_LIMIT_EXCEEDED",
        message: "Too many financial requests. Please slow down briefly.",
      });
    },
  });
}

export const financialWriteRateLimiter = createFinancialRateLimiter();

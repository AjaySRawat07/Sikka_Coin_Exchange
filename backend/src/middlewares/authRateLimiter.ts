import rateLimit from "express-rate-limit";
import { createDistributedRateLimitStore } from "../infra/redis.js";

export interface RateLimiterConfig {
  windowMs?: number;
  max?: number;
  message?: string;
  prefix?: string;
}

let limiterSeq = 0;

export const createRateLimiter = (options?: RateLimiterConfig) => {
  const store = createDistributedRateLimitStore(
    options?.prefix ?? `auth-${++limiterSeq}`,
  );
  return rateLimit({
    windowMs: options?.windowMs ?? 15 * 60 * 1000, // 15 minutes default
    limit: options?.max ?? 10,                     // 10 requests per IP default
    statusCode: 429,
    standardHeaders: "draft-7",
    legacyHeaders: false,
    passOnStoreError: true,
    ...(store ? { store } : {}),
    handler: (_req, res) => {
      res.status(429).json({
        success: false,
        message: options?.message ?? "Too many requests. Please try again later.",
      });
    },
  });
};


//  * Rate limiter for user registration (10 requests per 15 mins per IP).
export const registerRateLimiter = createRateLimiter({
  windowMs: 15 * 60 * 1000,
  max: 10,
  message: "Too many accounts created from this IP. Please try again after 15 minutes.",
});


//  * Rate limiter for user login

export const loginRateLimiter = createRateLimiter({
  windowMs: 15 * 60 * 1000,
  max: 5,
  message: "Too many login attempts from this IP. Please try again after 15 minutes.",
});


export const refreshRateLimiter = createRateLimiter({
  windowMs: 15 * 60 * 1000,
  max: 30,
  message: "Too many refresh attempts from this IP. Please try again later.",
});

export const verifyEmailRateLimiter = createRateLimiter({
  windowMs: 15 * 60 * 1000,
  max: 20,
  message: "Too many email verification attempts. Please try again later.",
});

export const resendVerificationRateLimiter = createRateLimiter({
  windowMs: 15 * 60 * 1000,
  max: 5,
  message: "Too many verification email requests. Please try again in 15 minutes.",
});

export const authRateLimiter = registerRateLimiter;

export default authRateLimiter;

import crypto from "node:crypto";
import pino from "pino";
import { pinoHttp } from "pino-http";
import type { Request, Response } from "express";

const isTest = process.env.NODE_ENV === "test";

export const logger = pino({
  level: isTest ? "silent" : (process.env.LOG_LEVEL ?? "info"),
  redact: {
    paths: [
      "req.headers.authorization",
      "req.headers.cookie",
      'res.headers["set-cookie"]',
      "password",
      "token",
      "refreshToken",
    ],
    censor: "[REDACTED]",
  },
  base: {
    service: "sikka-backend",
    env: process.env.NODE_ENV ?? "development",
  },
  timestamp: pino.stdTimeFunctions.isoTime,
});

export const httpLoggerMiddleware = pinoHttp({
  logger,
  autoLogging: {
    ignore: (req) =>
      isTest || req.url === "/health" || req.url === "/metrics",
  },
  genReqId: (req: Request, res: Response) => {
    const incoming = req.headers["x-request-id"];
    const id =
      typeof incoming === "string" && incoming.trim().length > 0 && incoming.length <= 64
        ? incoming.trim()
        : crypto.randomUUID();
    res.setHeader("X-Request-Id", id);
    return id;
  },
  customProps: (req: Request) => ({
    userId: req.auth?.userId ?? null,
    marketSymbol:
      typeof req.params?.symbol === "string"
        ? req.params.symbol.toUpperCase()
        : typeof req.body?.marketSymbol === "string"
          ? req.body.marketSymbol.toUpperCase()
          : undefined,
  }),
});

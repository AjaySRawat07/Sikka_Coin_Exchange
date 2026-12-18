import express, { type Request, type Response, type NextFunction } from "express";
import cors from "cors";
import helmet from "helmet";
import cookieParser from "cookie-parser";
import prisma from "./config/prisma.js";
import authRoutes from "./modules/auth/auth.routes.js";
import walletRoutes from "./modules/wallet/wallet.routes.js";
import depositRoutes from "./modules/deposit/deposit.routes.js";
import withdrawalRoutes from "./modules/withdrawal/withdrawal.routes.js";
import marketRoutes from "./modules/market/market.routes.js";
import orderRoutes from "./modules/order/order.routes.js";
import tradeRoutes from "./modules/trade/trade.routes.js";
import aiRoutes from "./modules/ai/ai.routes.js";
import behaviorRoutes from "./modules/behavior/behavior.routes.js";
import { aiHealthHandler } from "./modules/ai/ai.health.js";
import { emailService } from "./common/services/email.service.js";
import { binanceOracle } from "./modules/market-data/binance-oracle.client.js";
import { httpLoggerMiddleware, logger } from "./infra/logger.js";
import { metricsHttpMiddleware, metricsRouteHandler } from "./infra/metrics.js";
import { getRedisHealth } from "./infra/redis.js";
import { AppError } from "./utils/errors.js";

const app = express();

const allowedOrigins = (
  process.env.CORS_ORIGIN ?? "http://localhost:3000,http://127.0.0.1:3000,http://localhost"
)
  .split(",")
  .map((origin) => origin.trim())
  .filter(Boolean);

app.set("trust proxy", 1);

app.use(helmet());
app.use(httpLoggerMiddleware);
app.use(metricsHttpMiddleware);

app.use(
  cors({
    origin(requestOrigin, callback) {
      if (!requestOrigin || allowedOrigins.includes(requestOrigin)) {
        callback(null, true);
        return;
      }
      callback(null, false);
    },
    credentials: true,
    methods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
    allowedHeaders: [
      "Content-Type",
      "Authorization",
      "Idempotency-Key",
      "X-Request-Id",
    ],
  }),
);

app.use(express.json({ limit: "256kb" }));
app.use(cookieParser());

app.use("/api/auth", authRoutes);
app.use("/api/wallets", walletRoutes);
app.use("/api/deposits", depositRoutes);
app.use("/api/withdrawals", withdrawalRoutes);
app.use("/api/markets", marketRoutes);
app.use("/api/orders", orderRoutes);
app.use("/api/trades", tradeRoutes);
app.use("/api/behavior", behaviorRoutes);
app.use("/api/ai", aiRoutes);

app.get("/metrics", (req: Request, res: Response, next: NextFunction) => {
  metricsRouteHandler(req, res).catch(next);
});

app.get("/health", async (_req: Request, res: Response) => {
  try {
    await prisma.$queryRaw`SELECT 1`;
    const redis = await getRedisHealth();
    res.status(200).json({
      status: "healthy",
      database: "connected",
      redis: redis.status,
    });
  } catch (error) {
    logger.error({ err: error }, "Health check failed");
    res.status(503).json({ status: "unhealthy", database: "disconnected" });
  }
});

app.get("/health/market-data", (_req: Request, res: Response) => {
  res.status(200).json({
    success: true,
    data: binanceOracle.getHealth(),
  });
});

app.get("/health/ai", aiHealthHandler);

app.get("/health/email", async (req: Request, res: Response) => {
  const health = emailService.getHealth();
  if (req.query.verify === "true") {
    const verification = await emailService.verifyConnection();
    res.status(verification.ok ? 200 : 503).json({
      success: verification.ok,
      data: {
        ...health,
        smtpVerify: verification,
      },
    });
    return;
  }

  res.status(200).json({
    success: true,
    data: health,
  });
});

app.get("/", (_req: Request, res: Response) => {
  res.send("Sikka Exchange API is running");
});

app.use("/api", (req: Request, res: Response) => {
  res.status(404).json({
    success: false,
    code: "ROUTE_NOT_FOUND",
    message: `API endpoint '${req.method} ${req.originalUrl}' was not found`,
  });
});

app.use((err: Error, req: Request, res: Response, _next: NextFunction) => {
  if (err instanceof AppError) {
    res.status(err.statusCode).json({
      success: false,
      ...(err.code ? { code: err.code } : {}),
      message: err.message,
    });
    return;
  }

  const bodyParserErr = err as Error & { status?: number; type?: string };
  if (bodyParserErr.type === "entity.parse.failed" || (err instanceof SyntaxError && bodyParserErr.status === 400)) {
    res.status(400).json({
      success: false,
      code: "INVALID_JSON",
      message: "Malformed JSON request body",
    });
    return;
  }

  if (bodyParserErr.type === "entity.too.large" || bodyParserErr.status === 413) {
    res.status(413).json({
      success: false,
      code: "PAYLOAD_TOO_LARGE",
      message: "Request payload exceeds the 256KB maximum size",
    });
    return;
  }

  logger.error({ err, requestId: req.id }, "Unhandled Server Error");
  res.status(500).json({
    success: false,
    message: "Internal server error",
  });
});

export default app;

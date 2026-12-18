import { Router, type Request, type Response, type NextFunction } from "express";
import rateLimit, { ipKeyGenerator } from "express-rate-limit";
import { authenticate, optionalAuthenticate } from "../../middlewares/authenticate.js";
import { formatZodErrors } from "../../common/utils/validation.js";
import { createDistributedRateLimitStore } from "../../infra/redis.js";
import { UnauthorizedError } from "../../utils/errors.js";
import { aiHealthHandler } from "./ai.health.js";
import {
  behaviorCoachDailyLimiter,
  behaviorCoachHourlyLimiter,
  marketBriefRateLimiter,
  orderCheckDailyLimiter,
  orderCheckMinuteLimiter,
} from "./ai.rate-limit.js";
import {
  aiBehaviorCoachRequestSchema,
  aiChatRequestSchema,
  aiMarketSymbolParamSchema,
  aiOrderCheckRequestSchema,
} from "./ai.schema.js";
import { aiService } from "./ai.service.js";
import { aiSpotsService } from "./ai.spots.service.js";

const router = Router();
const aiChatStore = createDistributedRateLimitStore("ai-chat");

const aiChatLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  limit: 25,
  standardHeaders: "draft-8",
  legacyHeaders: false,
  passOnStoreError: true,
  ...(aiChatStore ? { store: aiChatStore } : {}),
  keyGenerator: (req) =>
    req.auth?.userId
      ? `ai:user:${req.auth.userId}`
      : `ai:ip:${ipKeyGenerator(req.ip ?? "127.0.0.1")}`,
  message: {
    success: false,
    code: "RATE_LIMIT_EXCEEDED",
    message: "AI Guide hourly limit reached (25/hour). Try again later.",
  },
});

router.get("/health", aiHealthHandler);

// Spot 1: Public cached 1-line terminal market brief
router.get(
  "/markets/:symbol/brief",
  marketBriefRateLimiter,
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const paramResult = aiMarketSymbolParamSchema.safeParse(req.params);
      if (!paramResult.success) {
        res.status(400).json({
          success: false,
          message: paramResult.error.issues[0]?.message ?? "Invalid market symbol",
        });
        return;
      }

      const data = await aiSpotsService.getMarketBrief(paramResult.data.symbol);
      res.status(200).json({
        success: true,
        data,
      });
    } catch (error) {
      next(error);
    }
  },
);

// Spot 2: Authenticated Order Ticket check (zero PII in shared Redis cache key)
router.post(
  "/order-check",
  authenticate,
  orderCheckMinuteLimiter,
  orderCheckDailyLimiter,
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      if (!req.auth) {
        throw new UnauthorizedError("Authentication required");
      }

      const parsed = aiOrderCheckRequestSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({
          success: false,
          message: "Validation failed",
          errors: formatZodErrors(parsed.error),
        });
        return;
      }

      const data = await aiSpotsService.checkOrderIdea({
        userId: req.auth.userId,
        marketSymbol: parsed.data.marketSymbol,
        side: parsed.data.side,
        price: parsed.data.price,
        quantity: parsed.data.quantity,
      });

      res.status(200).json({
        success: true,
        data,
      });
    } catch (error) {
      next(error);
    }
  },
);

// Spot 3: Authenticated Post-Trade Behavior Coach
router.post(
  "/behavior-coach",
  authenticate,
  behaviorCoachHourlyLimiter,
  behaviorCoachDailyLimiter,
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      if (!req.auth) {
        throw new UnauthorizedError("Authentication required");
      }

      const parsed = aiBehaviorCoachRequestSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({
          success: false,
          message: "Validation failed",
          errors: formatZodErrors(parsed.error),
        });
        return;
      }

      const data = await aiSpotsService.getBehaviorCoach({
        userId: req.auth.userId,
        scope: parsed.data.scope,
      });

      res.status(200).json({
        success: true,
        data,
      });
    } catch (error) {
      next(error);
    }
  },
);

// Interactive Read-Only Terminal Chat Drawer
router.post(
  "/chat",
  optionalAuthenticate,
  aiChatLimiter,
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const parsed = aiChatRequestSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({
          success: false,
          message: "Validation failed",
          errors: formatZodErrors(parsed.error),
        });
        return;
      }

      const reply = await aiService.chat(parsed.data, req.auth?.userId);
      res.status(200).json({
        success: true,
        data: reply,
      });
    } catch (error) {
      next(error);
    }
  },
);

export default router;

import { Router } from "express";
import { authenticate } from "../../middlewares/authenticate.js";
import { financialWriteRateLimiter } from "../../middlewares/financialRateLimiter.js";
import { requireTradingAccess } from "../../middlewares/requireTradingAccess.js";
import { withdrawalController } from "./withdrawal.controller.js";

const router = Router();

router.use(authenticate);

// Financial mutations require an ACTIVE account; suspended users may still view their withdrawals
router.post("/", financialWriteRateLimiter, requireTradingAccess, (req, res, next) => {
  withdrawalController.requestWithdrawal(req, res, next);
});

router.get("/", (req, res, next) => {
  withdrawalController.getWithdrawals(req, res, next);
});

router.get("/:id", (req, res, next) => {
  withdrawalController.getWithdrawalById(req, res, next);
});

export default router;

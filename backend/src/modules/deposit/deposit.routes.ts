import { Router } from "express";
import { authenticate } from "../../middlewares/authenticate.js";
import { financialWriteRateLimiter } from "../../middlewares/financialRateLimiter.js";
import { requireTradingAccess } from "../../middlewares/requireTradingAccess.js";
import { depositController } from "./deposit.controller.js";

const router = Router();

router.use(authenticate);

router.post("/", financialWriteRateLimiter, requireTradingAccess, (req, res, next) => {
  depositController.createDeposit(req, res, next);
});

router.get("/", (req, res, next) => {
  depositController.getDeposits(req, res, next);
});

router.get("/:id", (req, res, next) => {
  depositController.getDepositById(req, res, next);
});

export default router;

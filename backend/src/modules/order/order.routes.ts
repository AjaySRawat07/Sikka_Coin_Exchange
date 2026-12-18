import { Router } from "express";
import { authenticate } from "../../middlewares/authenticate.js";
import { financialWriteRateLimiter } from "../../middlewares/financialRateLimiter.js";
import { requireTradingAccess } from "../../middlewares/requireTradingAccess.js";
import { orderController } from "./order.controller.js";

const router = Router();

router.use(authenticate);

router.post("/", financialWriteRateLimiter, requireTradingAccess, (req, res, next) => {
  orderController.createOrder(req, res, next);
});

router.delete("/:id", financialWriteRateLimiter, requireTradingAccess, (req, res, next) => {
  orderController.cancelOrder(req, res, next);
});

router.get("/", (req, res, next) => {
  orderController.getOrders(req, res, next);
});

router.get("/:id", (req, res, next) => {
  orderController.getOrderById(req, res, next);
});

export default router;

import { Router } from "express";
import { authenticate } from "../../middlewares/authenticate.js";
import { tradeController } from "./trade.controller.js";

const router = Router();

router.use(authenticate);

router.get("/", (req, res, next) => {
  tradeController.getMyTrades(req, res, next);
});

export default router;

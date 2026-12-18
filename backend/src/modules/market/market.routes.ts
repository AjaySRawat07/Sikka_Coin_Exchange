import { Router } from "express";
import { marketController } from "./market.controller.js";
import { tradeController } from "../trade/trade.controller.js";

const router = Router();

router.get("/", (req, res, next) => {
  marketController.getMarkets(req, res, next);
});

router.get("/health", (req, res, next) => {
  marketController.getHealth(req, res, next);
});

router.get("/:symbol/ticker", (req, res, next) => {
  marketController.getMarketTicker(req, res, next);
});

router.get("/:symbol/klines", (req, res, next) => {
  marketController.getMarketKlines(req, res, next);
});

router.get("/:symbol/orderbook", (req, res, next) => {
  tradeController.getOrderBook(req, res, next);
});

router.get("/:symbol/trades", (req, res, next) => {
  tradeController.getMarketTrades(req, res, next);
});

router.get("/:symbol", (req, res, next) => {
  marketController.getMarketBySymbol(req, res, next);
});

export default router;

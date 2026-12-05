import { Router } from "express";
import { authenticate } from "../../middlewares/authenticate.js";
import { walletController } from "./wallet.controller.js";

const router = Router();

// Every wallet endpoint requires an authenticated session
router.use(authenticate);

router.get("/", (req, res, next) => {
  walletController.getWallets(req, res, next);
});

router.get("/:assetSymbol", (req, res, next) => {
  walletController.getWalletByAsset(req, res, next);
});

export default router;

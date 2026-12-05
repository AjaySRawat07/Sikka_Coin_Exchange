import type { Request, Response, NextFunction } from "express";
import { walletService } from "./wallet.service.js";
import { assetSymbolParamSchema } from "./wallet.schema.js";
import type { SerializedWallet, WalletWithTotal } from "./wallet.types.js";
import { UnauthorizedError } from "../../utils/errors.js";

export function serializeWallet(wallet: WalletWithTotal): SerializedWallet {
  const { precision } = wallet.asset;

  return {
    id: wallet.id,
    userId: wallet.userId,
    asset: wallet.asset,
    available: wallet.available.toFixed(precision),
    locked: wallet.locked.toFixed(precision),
    total: wallet.total.toFixed(precision),
    createdAt: wallet.createdAt,
    updatedAt: wallet.updatedAt,
  };
}

export class WalletController {
  async getWallets(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      if (!req.auth) {
        throw new UnauthorizedError("Authentication required");
      }

      const wallets = await walletService.getUserWallets(req.auth.userId);

      res.status(200).json({
        success: true,
        data: {
          wallets: wallets.map(serializeWallet),
        },
      });
    } catch (error) {
      next(error);
    }
  }

  async getWalletByAsset(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      if (!req.auth) {
        throw new UnauthorizedError("Authentication required");
      }

      const parseResult = assetSymbolParamSchema.safeParse(req.params);

      if (!parseResult.success) {
        const message = parseResult.error.issues[0]?.message ?? "Invalid asset symbol";

        res.status(400).json({
          success: false,
          message,
        });
        return;
      }

      const wallet = await walletService.getOrCreateWalletBySymbol(
        req.auth.userId,
        parseResult.data.assetSymbol,
      );

      res.status(200).json({
        success: true,
        data: {
          wallet: serializeWallet(wallet),
        },
      });
    } catch (error) {
      next(error);
    }
  }
}

export const walletController = new WalletController();
import type { Request, Response, NextFunction } from "express";
import { WalletScope } from "@prisma/client";
import { walletService } from "./wallet.service.js";
import { demoGrantService } from "./demo-grant.service.js";
import { assetSymbolParamSchema, walletScopeQuerySchema } from "./wallet.schema.js";
import type { SerializedWallet, WalletWithTotal } from "./wallet.types.js";
import { UnauthorizedError } from "../../utils/errors.js";

export function serializeWallet(wallet: WalletWithTotal): SerializedWallet {
  const { precision } = wallet.asset;

  return {
    id: wallet.id,
    userId: wallet.userId,
    scope: wallet.scope ?? WalletScope.STANDARD,
    asset: {
      ...wallet.asset,
      isVirtual: wallet.asset.isVirtual ?? false,
      canDeposit: wallet.asset.canDeposit ?? true,
      canWithdraw: wallet.asset.canWithdraw ?? true,
      logoSymbol: wallet.asset.logoSymbol ?? wallet.asset.symbol,
    },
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

      const queryResult = walletScopeQuerySchema.safeParse(req.query);
      if (!queryResult.success) {
        res.status(400).json({
          success: false,
          message: queryResult.error.issues[0]?.message ?? "Invalid wallet scope filter",
        });
        return;
      }

      const wallets = await walletService.getUserWallets(req.auth.userId);
      const filteredWallets = queryResult.data.scope
        ? wallets.filter((wallet) => wallet.scope === queryResult.data.scope)
        : wallets;

      res.status(200).json({
        success: true,
        data: {
          wallets: filteredWallets.map(serializeWallet),
        },
      });
    } catch (error) {
      next(error);
    }
  }

  async getDemoGrant(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      if (!req.auth) {
        throw new UnauthorizedError("Authentication required");
      }

      const grant = await demoGrantService.getUserDemoGrant(req.auth.userId);

      res.status(200).json({
        success: true,
        data: {
          grant,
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

      const queryResult = walletScopeQuerySchema.safeParse(req.query);
      if (!queryResult.success) {
        res.status(400).json({
          success: false,
          message: queryResult.error.issues[0]?.message ?? "Invalid wallet scope filter",
        });
        return;
      }

      const wallet = queryResult.data.scope
        ? await walletService.getOrCreateWalletBySymbol(
            req.auth.userId,
            parseResult.data.assetSymbol,
            queryResult.data.scope,
          )
        : await walletService.getOrCreateWalletBySymbol(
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
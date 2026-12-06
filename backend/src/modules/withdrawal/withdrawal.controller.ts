import type { Request, Response, NextFunction } from "express";
import { withdrawalService } from "./withdrawal.service.js";
import {
  createWithdrawalBodySchema,
  idempotencyHeaderSchema,
  withdrawalIdParamSchema,
} from "./withdrawal.schema.js";
import type { SerializedWithdrawal, WithdrawalRecord } from "./withdrawal.types.js";
import { serializeWallet } from "../wallet/wallet.controller.js";
import { formatZodErrors } from "../../common/utils/validation.js";
import { UnauthorizedError } from "../../utils/errors.js";

function serializeWithdrawal(withdrawal: WithdrawalRecord): SerializedWithdrawal {
  const { asset } = withdrawal.wallet;

  return {
    id: withdrawal.id,
    userId: withdrawal.userId,
    walletId: withdrawal.walletId,
    amount: withdrawal.amount.toFixed(asset.precision),
    destinationAddress: withdrawal.destinationAddress,
    status: withdrawal.status,
    idempotencyKey: withdrawal.idempotencyKey,
    failureReason: withdrawal.failureReason,
    completedAt: withdrawal.completedAt,
    failedAt: withdrawal.failedAt,
    createdAt: withdrawal.createdAt,
    updatedAt: withdrawal.updatedAt,
    asset,
  };
}

export class WithdrawalController {
  async requestWithdrawal(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      if (!req.auth) {
        throw new UnauthorizedError("Authentication required");
      }

      const keyResult = idempotencyHeaderSchema.safeParse(req.headers["idempotency-key"]);
      if (!keyResult.success) {
        res.status(400).json({
          success: false,
          message: keyResult.error.issues[0]?.message ?? "Idempotency-Key header is required",
        });
        return;
      }

      const bodyResult = createWithdrawalBodySchema.safeParse(req.body);
      if (!bodyResult.success) {
        res.status(400).json({
          success: false,
          message: "Validation failed",
          errors: formatZodErrors(bodyResult.error),
        });
        return;
      }

      const result = await withdrawalService.requestWithdrawal({
        userId: req.auth.userId,
        assetSymbol: bodyResult.data.assetSymbol,
        amount: bodyResult.data.amount,
        destinationAddress: bodyResult.data.destinationAddress,
        idempotencyKey: keyResult.data,
      });

      res.status(result.idempotentReplay ? 200 : 201).json({
        success: true,
        message: result.idempotentReplay
          ? "Withdrawal request already processed"
          : "Withdrawal request created and funds locked",
        data: {
          withdrawal: serializeWithdrawal(result.withdrawal),
          wallet: serializeWallet(result.wallet),
        },
      });
    } catch (error) {
      next(error);
    }
  }

  async getWithdrawals(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      if (!req.auth) {
        throw new UnauthorizedError("Authentication required");
      }

      const withdrawals = await withdrawalService.getUserWithdrawals(req.auth.userId);

      res.status(200).json({
        success: true,
        data: {
          withdrawals: withdrawals.map(serializeWithdrawal),
        },
      });
    } catch (error) {
      next(error);
    }
  }

  async getWithdrawalById(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      if (!req.auth) {
        throw new UnauthorizedError("Authentication required");
      }

      const paramResult = withdrawalIdParamSchema.safeParse(req.params);
      if (!paramResult.success) {
        res.status(400).json({
          success: false,
          message: paramResult.error.issues[0]?.message ?? "Invalid withdrawal ID",
        });
        return;
      }

      const withdrawal = await withdrawalService.getUserWithdrawalById(
        req.auth.userId,
        paramResult.data.id,
      );

      res.status(200).json({
        success: true,
        data: {
          withdrawal: serializeWithdrawal(withdrawal),
        },
      });
    } catch (error) {
      next(error);
    }
  }
}

export const withdrawalController = new WithdrawalController();

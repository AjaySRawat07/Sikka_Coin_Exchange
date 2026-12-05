import type { Request, Response, NextFunction } from "express";
import type { ZodError } from "zod";
import { depositService } from "./deposit.service.js";
import {
  createDepositBodySchema,
  depositIdParamSchema,
  idempotencyHeaderSchema,
} from "./deposit.schema.js";
import type { DepositRecord, SerializedDeposit } from "./deposit.types.js";
import { serializeWallet } from "../wallet/wallet.controller.js";
import { UnauthorizedError } from "../../utils/errors.js";

function formatValidationErrors(error: ZodError): Record<string, string[]> {
  const validationErrors: Record<string, string[]> = {};
  for (const issue of error.issues) {
    const field = issue.path.join(".") || "body";
    if (!validationErrors[field]) {
      validationErrors[field] = [];
    }
    validationErrors[field].push(issue.message);
  }
  return validationErrors;
}

function serializeDeposit(deposit: DepositRecord): SerializedDeposit {
  const { asset } = deposit.wallet;

  return {
    id: deposit.id,
    userId: deposit.userId,
    walletId: deposit.walletId,
    amount: deposit.amount.toFixed(asset.precision),
    status: deposit.status,
    idempotencyKey: deposit.idempotencyKey,
    failureReason: deposit.failureReason,
    completedAt: deposit.completedAt,
    createdAt: deposit.createdAt,
    updatedAt: deposit.updatedAt,
    asset,
  };
}

export class DepositController {
  async createDeposit(req: Request, res: Response, next: NextFunction): Promise<void> {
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

      const bodyResult = createDepositBodySchema.safeParse(req.body);
      if (!bodyResult.success) {
        res.status(400).json({
          success: false,
          message: "Validation failed",
          errors: formatValidationErrors(bodyResult.error),
        });
        return;
      }

      const result = await depositService.createDeposit({
        userId: req.auth.userId,
        assetSymbol: bodyResult.data.assetSymbol,
        amount: bodyResult.data.amount,
        idempotencyKey: keyResult.data,
      });

      res.status(result.idempotentReplay ? 200 : 201).json({
        success: true,
        message: result.idempotentReplay
          ? "Deposit already processed"
          : "Deposit completed successfully",
        data: {
          deposit: serializeDeposit(result.deposit),
          wallet: serializeWallet(result.wallet),
        },
      });
    } catch (error) {
      next(error);
    }
  }

  async getDeposits(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      if (!req.auth) {
        throw new UnauthorizedError("Authentication required");
      }

      const deposits = await depositService.getUserDeposits(req.auth.userId);

      res.status(200).json({
        success: true,
        data: {
          deposits: deposits.map(serializeDeposit),
        },
      });
    } catch (error) {
      next(error);
    }
  }

  async getDepositById(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      if (!req.auth) {
        throw new UnauthorizedError("Authentication required");
      }

      const paramResult = depositIdParamSchema.safeParse(req.params);
      if (!paramResult.success) {
        res.status(400).json({
          success: false,
          message: paramResult.error.issues[0]?.message ?? "Invalid deposit ID",
        });
        return;
      }

      const deposit = await depositService.getUserDepositById(
        req.auth.userId,
        paramResult.data.id,
      );

      res.status(200).json({
        success: true,
        data: {
          deposit: serializeDeposit(deposit),
        },
      });
    } catch (error) {
      next(error);
    }
  }
}

export const depositController = new DepositController();

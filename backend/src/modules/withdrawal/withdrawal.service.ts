import { Prisma } from "@prisma/client";
import { withdrawalRepository } from "./withdrawal.repository.js";
import {
  BadRequestError,
  ConflictError,
  ForbiddenError,
  NotFoundError,
} from "../../utils/errors.js";
import { withWalletTotal } from "../wallet/wallet.utils.js";
import type {
  CreateWithdrawalInput,
  CreateWithdrawalResult,
  WithdrawalAssetConfig,
  WithdrawalRecord,
  WithdrawalTransitionResult,
} from "./withdrawal.types.js";

function isUniqueConstraintError(error: unknown): boolean {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002";
}

export class WithdrawalService {
  private assertReplayMatches(
    existing: WithdrawalRecord,
    asset: WithdrawalAssetConfig,
    requestedAmount: Prisma.Decimal,
    requestedDestination: string,
  ): void {
    if (
      existing.wallet.asset.id !== asset.id ||
      !existing.amount.equals(requestedAmount) ||
      existing.destinationAddress !== requestedDestination
    ) {
      throw new ConflictError("Idempotency key has already been used with a different payload");
    }
  }

  private async resolveIdempotentReplay(
    existing: WithdrawalRecord,
    asset: WithdrawalAssetConfig,
    requestedAmount: Prisma.Decimal,
    requestedDestination: string,
    userId: string,
  ): Promise<CreateWithdrawalResult> {
    this.assertReplayMatches(existing, asset, requestedAmount, requestedDestination);

    const wallet = await withdrawalRepository.findWalletByUserAndAsset(userId, asset.id);
    if (!wallet) {
      throw new Error(`Wallet missing for existing withdrawal ${existing.id}`);
    }

    return {
      withdrawal: existing,
      wallet: withWalletTotal(wallet),
      idempotentReplay: true,
    };
  }

  async requestWithdrawal(input: CreateWithdrawalInput): Promise<CreateWithdrawalResult> {
    const symbol = input.assetSymbol.trim().toUpperCase();
    const idempotencyKey = input.idempotencyKey.trim();
    const destinationAddress = input.destinationAddress.trim();
    const amountDecimal = new Prisma.Decimal(input.amount);

    if (!amountDecimal.isFinite() || amountDecimal.lte(0)) {
      throw new BadRequestError("Withdrawal amount must be greater than zero");
    }

    if (!destinationAddress) {
      throw new BadRequestError("Destination address is required");
    }

    const asset = await withdrawalRepository.findAssetBySymbol(symbol);
    if (!asset) {
      throw new NotFoundError(`Asset '${symbol}' was not found`);
    }

    const existing = await withdrawalRepository.findByUserAndIdempotencyKey(
      input.userId,
      idempotencyKey,
    );
    if (existing) {
      return this.resolveIdempotentReplay(
        existing,
        asset,
        amountDecimal,
        destinationAddress,
        input.userId,
      );
    }

    if (!asset.isActive) {
      throw new BadRequestError(`Asset '${asset.symbol}' is not active for withdrawals`);
    }

    if (asset.isVirtual || asset.canWithdraw === false) {
      throw new ForbiddenError(
        `Asset '${asset.symbol}' is a non-withdrawable virtual demo asset`,
      );
    }

    if (amountDecimal.decimalPlaces() > asset.precision) {
      throw new BadRequestError(
        `Amount exceeds maximum precision of ${asset.precision} decimal places for ${asset.symbol}`,
      );
    }

    if (amountDecimal.lt(asset.minWithdrawal)) {
      throw new BadRequestError(
        `Minimum withdrawal for ${asset.symbol} is ${asset.minWithdrawal.toFixed(asset.precision)}`,
      );
    }

    try {
      const { withdrawal, wallet, alreadyExisted } = await withdrawalRepository.requestWithdrawal({
        userId: input.userId,
        assetId: asset.id,
        assetSymbol: asset.symbol,
        amount: amountDecimal,
        destinationAddress,
        idempotencyKey,
      });

      if (alreadyExisted) {
        this.assertReplayMatches(withdrawal, asset, amountDecimal, destinationAddress);
      }

      return {
        withdrawal,
        wallet: withWalletTotal(wallet),
        idempotentReplay: Boolean(alreadyExisted),
      };
    } catch (error) {
      if (isUniqueConstraintError(error)) {
        const concurrentWithdrawal = await withdrawalRepository.findByUserAndIdempotencyKey(
          input.userId,
          idempotencyKey,
        );
        if (concurrentWithdrawal) {
          return this.resolveIdempotentReplay(
            concurrentWithdrawal,
            asset,
            amountDecimal,
            destinationAddress,
            input.userId,
          );
        }
      }
      throw error;
    }
  }

  async getUserWithdrawals(userId: string): Promise<WithdrawalRecord[]> {
    return withdrawalRepository.findAllByUserId(userId);
  }

  async getUserWithdrawalById(userId: string, withdrawalId: string): Promise<WithdrawalRecord> {
    const withdrawal = await withdrawalRepository.findByIdAndUserId(withdrawalId, userId);
    if (!withdrawal) {
      throw new NotFoundError("Withdrawal not found");
    }
    return withdrawal;
  }

  // Internal settlement transitions—must only be invoked by trusted workers/webhooks, never user routes.
  async completeWithdrawal(withdrawalId: string): Promise<WithdrawalTransitionResult> {
    const { withdrawal, wallet } = await withdrawalRepository.completeWithdrawal(withdrawalId);
    return {
      withdrawal,
      wallet: withWalletTotal(wallet),
    };
  }

  async failWithdrawal(withdrawalId: string, reason: string): Promise<WithdrawalTransitionResult> {
    const normalizedReason = reason.trim();
    if (!normalizedReason) {
      throw new BadRequestError("Failure reason is required");
    }

    const { withdrawal, wallet } = await withdrawalRepository.failWithdrawal(
      withdrawalId,
      normalizedReason,
    );
    return {
      withdrawal,
      wallet: withWalletTotal(wallet),
    };
  }
}

export const withdrawalService = new WithdrawalService();

import { Prisma } from "@prisma/client";
import { depositRepository } from "./deposit.repository.js";
import { BadRequestError, ConflictError, NotFoundError } from "../../utils/errors.js";
import type { WalletRecord, WalletWithTotal } from "../wallet/wallet.types.js";
import type {
  CreateDepositInput,
  CreateDepositResult,
  DepositAssetConfig,
  DepositRecord,
} from "./deposit.types.js";

function withTotal(wallet: WalletRecord): WalletWithTotal {
  return {
    ...wallet,
    total: wallet.available.plus(wallet.locked),
  };
}

function isUniqueConstraintError(error: unknown): boolean {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002";
}

export class DepositService {
  private async resolveIdempotentReplay(
    existing: DepositRecord,
    asset: DepositAssetConfig,
    requestedAmount: Prisma.Decimal,
    userId: string,
  ): Promise<CreateDepositResult> {
    if (existing.wallet.asset.id !== asset.id || !existing.amount.equals(requestedAmount)) {
      throw new ConflictError("Idempotency key has already been used with a different payload");
    }

    const wallet = await depositRepository.findWalletByUserAndAsset(userId, asset.id);
    if (!wallet) {
      throw new Error(`Wallet missing for existing deposit ${existing.id}`);
    }

    return {
      deposit: existing,
      wallet: withTotal(wallet),
      idempotentReplay: true,
    };
  }

  async createDeposit(input: CreateDepositInput): Promise<CreateDepositResult> {
    const symbol = input.assetSymbol.trim().toUpperCase();
    const idempotencyKey = input.idempotencyKey.trim();
    const amountDecimal = new Prisma.Decimal(input.amount);

    if (!amountDecimal.isFinite() || amountDecimal.lte(0)) {
      throw new BadRequestError("Deposit amount must be greater than zero");
    }

    const asset = await depositRepository.findAssetBySymbol(symbol);
    if (!asset) {
      throw new NotFoundError(`Asset '${symbol}' was not found`);
    }

    // Fast-path idempotency check before creating or locking any wallet rows
    const existing = await depositRepository.findByUserAndIdempotencyKey(
      input.userId,
      idempotencyKey,
    );
    if (existing) {
      return this.resolveIdempotentReplay(existing, asset, amountDecimal, input.userId);
    }

    if (!asset.isActive) {
      throw new BadRequestError(`Asset '${asset.symbol}' is not active for deposits`);
    }

    if (asset.isVirtual || asset.canDeposit === false) {
      throw new BadRequestError(
        `Asset '${asset.symbol}' is a virtual demo asset and cannot be manually deposited`,
      );
    }

    if (amountDecimal.decimalPlaces() > asset.precision) {
      throw new BadRequestError(
        `Amount exceeds maximum precision of ${asset.precision} decimal places for ${asset.symbol}`,
      );
    }

    if (amountDecimal.lt(asset.minDeposit)) {
      throw new BadRequestError(
        `Minimum deposit for ${asset.symbol} is ${asset.minDeposit.toFixed(asset.precision)}`,
      );
    }

    try {
      const { deposit, wallet } = await depositRepository.executeCompletedDeposit({
        userId: input.userId,
        assetId: asset.id,
        assetSymbol: asset.symbol,
        amount: amountDecimal,
        idempotencyKey,
      });

      return {
        deposit,
        wallet: withTotal(wallet),
        idempotentReplay: false,
      };
    } catch (error) {
      // Concurrent retry race: another request committed the same (userId, idempotencyKey) first
      if (isUniqueConstraintError(error)) {
        const concurrentDeposit = await depositRepository.findByUserAndIdempotencyKey(
          input.userId,
          idempotencyKey,
        );
        if (concurrentDeposit) {
          return this.resolveIdempotentReplay(
            concurrentDeposit,
            asset,
            amountDecimal,
            input.userId,
          );
        }
      }
      throw error;
    }
  }

  async getUserDeposits(userId: string): Promise<DepositRecord[]> {
    return depositRepository.findAllByUserId(userId);
  }

  async getUserDepositById(userId: string, depositId: string): Promise<DepositRecord> {
    const deposit = await depositRepository.findByIdAndUserId(depositId, userId);
    if (!deposit) {
      throw new NotFoundError("Deposit not found");
    }
    return deposit;
  }
}

export const depositService = new DepositService();

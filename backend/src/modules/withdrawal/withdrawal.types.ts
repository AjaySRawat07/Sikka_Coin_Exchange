import type { AssetType, Prisma, WithdrawalStatus } from "@prisma/client";
import type { WalletWithTotal } from "../wallet/wallet.types.js";

export interface CreateWithdrawalInput {
  userId: string;
  assetSymbol: string;
  amount: string;
  destinationAddress: string;
  idempotencyKey: string;
}

export interface WithdrawalAssetInfo {
  id: string;
  symbol: string;
  name: string;
  type: AssetType;
  precision: number;
}

export interface WithdrawalAssetConfig extends WithdrawalAssetInfo {
  minWithdrawal: Prisma.Decimal;
  isActive: boolean;
  isVirtual?: boolean;
  canWithdraw?: boolean;
}

export interface WithdrawalRecord {
  id: string;
  userId: string;
  walletId: string;
  amount: Prisma.Decimal;
  destinationAddress: string;
  status: WithdrawalStatus;
  idempotencyKey: string;
  failureReason: string | null;
  completedAt: Date | null;
  failedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
  wallet: {
    asset: WithdrawalAssetInfo;
  };
}

export interface CreateWithdrawalResult {
  withdrawal: WithdrawalRecord;
  wallet: WalletWithTotal;
  idempotentReplay: boolean;
}

export interface WithdrawalTransitionResult {
  withdrawal: WithdrawalRecord;
  wallet: WalletWithTotal;
}

export interface SerializedWithdrawal {
  id: string;
  userId: string;
  walletId: string;
  amount: string;
  destinationAddress: string;
  status: WithdrawalStatus;
  idempotencyKey: string;
  failureReason: string | null;
  completedAt: Date | null;
  failedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
  asset: WithdrawalAssetInfo;
}

import type { AssetType, DepositStatus, Prisma } from "@prisma/client";
import type { WalletWithTotal } from "../wallet/wallet.types.js";

export interface CreateDepositInput {
  userId: string;
  assetSymbol: string;
  amount: string;
  idempotencyKey: string;
}

export interface DepositAssetInfo {
  id: string;
  symbol: string;
  name: string;
  type: AssetType;
  precision: number;
}

export interface DepositAssetConfig extends DepositAssetInfo {
  minDeposit: Prisma.Decimal;
  isActive: boolean;
  isVirtual?: boolean;
  canDeposit?: boolean;
}

export interface DepositRecord {
  id: string;
  userId: string;
  walletId: string;
  amount: Prisma.Decimal;
  status: DepositStatus;
  idempotencyKey: string;
  failureReason: string | null;
  completedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
  wallet: {
    asset: DepositAssetInfo;
  };
}

export interface CreateDepositResult {
  deposit: DepositRecord;
  wallet: WalletWithTotal;
  idempotentReplay: boolean;
}

export interface SerializedDeposit {
  id: string;
  userId: string;
  walletId: string;
  amount: string;
  status: DepositStatus;
  idempotencyKey: string;
  failureReason: string | null;
  completedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
  asset: DepositAssetInfo;
}

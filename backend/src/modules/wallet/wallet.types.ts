import type { AssetType, Prisma, WalletScope } from "@prisma/client";

export interface WalletAssetInfo {
  id: string;
  symbol: string;
  name: string;
  type: AssetType;
  precision: number;
  isActive: boolean;
  isVirtual?: boolean;
  canDeposit?: boolean;
  canWithdraw?: boolean;
  logoSymbol?: string | null;
}

export interface WalletRecord {
  id: string;
  userId: string;
  assetId: string;
  scope: WalletScope;
  available: Prisma.Decimal;
  locked: Prisma.Decimal;
  createdAt: Date;
  updatedAt: Date;
  asset: WalletAssetInfo;
}

export interface WalletWithTotal extends WalletRecord {
  total: Prisma.Decimal;
}

export interface SerializedWallet {
  id: string;
  userId: string;
  scope: WalletScope;
  asset: WalletAssetInfo;
  available: string;
  locked: string;
  total: string;
  createdAt: Date;
  updatedAt: Date;
}

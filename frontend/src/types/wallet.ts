export type AssetType = "FIAT" | "CRYPTO";
export type WalletScope = "STANDARD" | "DEMO";
export type DepositStatus = "PENDING" | "COMPLETED" | "FAILED";
export type WithdrawalStatus = "PENDING" | "COMPLETED" | "FAILED";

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

export interface WalletDTO {
  id: string;
  userId: string;
  scope?: WalletScope;
  asset: WalletAssetInfo;
  available: string;
  locked: string;
  total: string;
  createdAt: string;
  updatedAt: string;
}

export interface DemoGrantDTO {
  id: string;
  userId: string;
  walletId: string;
  assetSymbol: string;
  amount: string;
  reason: string;
  createdAt: string;
}

export interface DepositDTO {
  id: string;
  userId: string;
  walletId: string;
  amount: string;
  status: DepositStatus;
  idempotencyKey: string;
  failureReason: string | null;
  completedAt: string | null;
  createdAt: string;
  updatedAt: string;
  asset: WalletAssetInfo;
}

export interface WithdrawalDTO {
  id: string;
  userId: string;
  walletId: string;
  amount: string;
  destinationAddress: string;
  status: WithdrawalStatus;
  idempotencyKey: string;
  failureReason: string | null;
  completedAt: string | null;
  failedAt: string | null;
  createdAt: string;
  updatedAt: string;
  asset: WalletAssetInfo;
}

export interface CreateDepositPayload {
  assetSymbol: string;
  amount: string;
}

export interface CreateWithdrawalPayload {
  assetSymbol: string;
  amount: string;
  destinationAddress: string;
}

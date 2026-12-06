import type { WalletRecord, WalletWithTotal } from "./wallet.types.js";

export function withWalletTotal(wallet: WalletRecord): WalletWithTotal {
  return {
    ...wallet,
    total: wallet.available.plus(wallet.locked),
  };
}

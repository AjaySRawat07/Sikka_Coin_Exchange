import { Prisma, WalletScope } from "@prisma/client";
import { walletRepository } from "./wallet.repository.js";
import { BadRequestError, NotFoundError } from "../../utils/errors.js";
import type { WalletRecord, WalletWithTotal } from "./wallet.types.js";

function withTotal(wallet: WalletRecord): WalletWithTotal {
  return {
    ...wallet,
    total: wallet.available.plus(wallet.locked),
  };
}

export class WalletService {
  async getUserWallets(userId: string): Promise<WalletWithTotal[]> {
    const wallets = await walletRepository.findAllByUserId(userId);
    return wallets.map(withTotal);
  }

  // Retrieves the user's wallet for an asset, lazily creating a zero-balance wallet
  // if one does not yet exist and the asset is active.
  async getOrCreateWalletBySymbol(
    userId: string,
    rawSymbol: string,
    scope?: WalletScope,
  ): Promise<WalletWithTotal> {
    const symbol = rawSymbol.trim().toUpperCase();

    const asset = await walletRepository.findAssetBySymbol(symbol);
    if (!asset) {
      throw new NotFoundError(`Asset '${symbol}' was not found`);
    }

    const resolvedScope =
      scope ?? (asset.isVirtual ? WalletScope.DEMO : WalletScope.STANDARD);

    if (asset.isVirtual && resolvedScope !== WalletScope.DEMO) {
      throw new BadRequestError(`Virtual asset '${asset.symbol}' belongs strictly to DEMO scope`);
    }

    const existing = await walletRepository.findByUserAndAsset(userId, asset.id, resolvedScope);
    if (existing) {
      return withTotal(existing);
    }

    if (!asset.isActive) {
      throw new NotFoundError(`Asset '${asset.symbol}' is not available for new wallets`);
    }

    try {
      const created = await walletRepository.create(userId, asset.id, resolvedScope);
      return withTotal(created);
    } catch (error) {
      // Concurrency guard: simultaneous GET requests racing to initialize the same wallet
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
        const concurrentWallet = await walletRepository.findByUserAndAsset(
          userId,
          asset.id,
          resolvedScope,
        );
        if (concurrentWallet) {
          return withTotal(concurrentWallet);
        }
      }
      throw error;
    }
  }
}

export const walletService = new WalletService();

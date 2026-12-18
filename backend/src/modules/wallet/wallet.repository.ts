import { Prisma, WalletScope } from "@prisma/client";
import prisma from "../../config/prisma.js";
import { walletSelect } from "./wallet.select.js";
import type { WalletAssetInfo, WalletRecord } from "./wallet.types.js";

export class WalletRepository {
  async findAssetBySymbol(symbol: string): Promise<WalletAssetInfo | null> {
    return prisma.asset.findUnique({
      where: { symbol },
      select: {
        id: true,
        symbol: true,
        name: true,
        type: true,
        precision: true,
        isActive: true,
        isVirtual: true,
        canDeposit: true,
        canWithdraw: true,
        logoSymbol: true,
      },
    });
  }

  async findAllByUserId(userId: string): Promise<WalletRecord[]> {
    return prisma.wallet.findMany({
      where: { userId },
      select: walletSelect,
      orderBy: [
        { scope: "desc" },
        {
          asset: {
            symbol: "asc",
          },
        },
      ],
    });
  }

  async findByUserAndAsset(
    userId: string,
    assetId: string,
    scope: WalletScope = WalletScope.STANDARD,
  ): Promise<WalletRecord | null> {
    return prisma.wallet.findUnique({
      where: {
        userId_assetId_scope: {
          userId,
          assetId,
          scope,
        },
      },
      select: walletSelect,
    });
  }

  async create(
    userId: string,
    assetId: string,
    scope: WalletScope = WalletScope.STANDARD,
  ): Promise<WalletRecord> {
    return prisma.wallet.create({
      data: {
        userId,
        assetId,
        scope,
        available: new Prisma.Decimal(0),
        locked: new Prisma.Decimal(0),
      },
      select: walletSelect,
    });
  }
}

export const walletRepository = new WalletRepository();

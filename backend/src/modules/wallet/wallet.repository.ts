import { Prisma } from "@prisma/client";
import prisma from "../../config/prisma.js";
import type { WalletAssetInfo, WalletRecord } from "./wallet.types.js";

const walletSelect = {
  id: true,
  userId: true,
  assetId: true,
  available: true,
  locked: true,
  createdAt: true,
  updatedAt: true,
  asset: {
    select: {
      id: true,
      symbol: true,
      name: true,
      type: true,
      precision: true,
      isActive: true,
    },
  },
} satisfies Prisma.WalletSelect;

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
      },
    });
  }

  async findAllByUserId(userId: string): Promise<WalletRecord[]> {
    return prisma.wallet.findMany({
      where: { userId },
      select: walletSelect,
      orderBy: {
        asset: {
          symbol: "asc",
        },
      },
    });
  }

  async findByUserAndAsset(userId: string, assetId: string): Promise<WalletRecord | null> {
    return prisma.wallet.findUnique({
      where: {
        userId_assetId: {
          userId,
          assetId,
        },
      },
      select: walletSelect,
    });
  }

  async create(userId: string, assetId: string): Promise<WalletRecord> {
    return prisma.wallet.create({
      data: {
        userId,
        assetId,
        available: new Prisma.Decimal(0),
        locked: new Prisma.Decimal(0),
      },
      select: walletSelect,
    });
  }
}

export const walletRepository = new WalletRepository();

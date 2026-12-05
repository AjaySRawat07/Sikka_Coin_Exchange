import type { Prisma } from "@prisma/client";

export const walletSelect = {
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

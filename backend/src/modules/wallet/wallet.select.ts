import type { Prisma } from "@prisma/client";

export const walletSelect = {
  id: true,
  userId: true,
  assetId: true,
  scope: true,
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
      isVirtual: true,
      canDeposit: true,
      canWithdraw: true,
      logoSymbol: true,
    },
  },
} satisfies Prisma.WalletSelect;

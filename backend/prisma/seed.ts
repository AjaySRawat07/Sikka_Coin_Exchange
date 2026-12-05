import { AssetType } from "@prisma/client";
import prisma from "../src/config/prisma.js";

const INITIAL_ASSETS = [
  {
    symbol: "INR",
    name: "Indian Rupee",
    type: AssetType.FIAT,
    precision: 2,
    minDeposit: "100",
    minWithdrawal: "100",
    isActive: true,
  },
  {
    symbol: "BTC",
    name: "Bitcoin",
    type: AssetType.CRYPTO,
    precision: 8,
    minDeposit: "0.0001",
    minWithdrawal: "0.0005",
    isActive: true,
  },
  {
    symbol: "ETH",
    name: "Ethereum",
    type: AssetType.CRYPTO,
    precision: 18,
    minDeposit: "0.001",
    minWithdrawal: "0.005",
    isActive: true,
  },
];

async function main() {
  for (const asset of INITIAL_ASSETS) {
    await prisma.asset.upsert({
      where: { symbol: asset.symbol },
      update: {
        name: asset.name,
        type: asset.type,
        precision: asset.precision,
        minDeposit: asset.minDeposit,
        minWithdrawal: asset.minWithdrawal,
        isActive: asset.isActive,
      },
      create: asset,
    });
  }

  console.log(`Seeded ${INITIAL_ASSETS.length} assets (INR, BTC, ETH).`);
}

main()
  .catch((error) => {
    console.error("Seed failed:", error);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });

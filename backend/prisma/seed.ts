import { AssetType, MarketStatus, UserStatus } from "@prisma/client";
import prisma from "../src/config/prisma.js";
import { depositService } from "../src/modules/deposit/deposit.service.js";

const SYSTEM_FEE_EMAIL = "fees@sikka.internal";
const MM_BOT_EMAIL = "mm-bot@sikka.internal";
const DISABLED_PASSWORD_HASH =
  "$argon2id$v=19$m=19456,t=2,p=1$kOWqRCgAgB0u44xSDeSuuQ$9s5WDmNfs2zV9VJvJG3obm53nAM/S+k3irOi0+sCG6s";

const MM_INITIAL_DEPOSITS = [
  { assetSymbol: "USDT", amount: "500000", idempotencyKey: "seed-mm-bot-usdt-v1" },
  { assetSymbol: "BTC", amount: "10", idempotencyKey: "seed-mm-bot-btc-v1" },
  { assetSymbol: "ETH", amount: "100", idempotencyKey: "seed-mm-bot-eth-v1" },
];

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
    symbol: "USDT",
    name: "Tether USD",
    type: AssetType.CRYPTO,
    precision: 6,
    minDeposit: "10",
    minWithdrawal: "10",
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

const INITIAL_MARKETS = [
  {
    symbol: "BTC_USDT",
    baseSymbol: "BTC",
    quoteSymbol: "USDT",
    status: MarketStatus.TRADING,
    tickSize: "0.01",
    stepSize: "0.00001",
    minQty: "0.0001",
    minNotional: "10",
    makerFeeRate: "0.001",
    takerFeeRate: "0.001",
    externalSymbol: "BTCUSDT",
  },
  {
    symbol: "ETH_USDT",
    baseSymbol: "ETH",
    quoteSymbol: "USDT",
    status: MarketStatus.TRADING,
    tickSize: "0.01",
    stepSize: "0.0001",
    minQty: "0.001",
    minNotional: "10",
    makerFeeRate: "0.001",
    takerFeeRate: "0.001",
    externalSymbol: "ETHUSDT",
  },
];

async function main() {
  const assetIdsBySymbol = new Map<string, string>();

  for (const asset of INITIAL_ASSETS) {
    const upserted = await prisma.asset.upsert({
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
      select: { id: true, symbol: true },
    });
    assetIdsBySymbol.set(upserted.symbol, upserted.id);
  }

  for (const market of INITIAL_MARKETS) {
    const baseAssetId = assetIdsBySymbol.get(market.baseSymbol);
    const quoteAssetId = assetIdsBySymbol.get(market.quoteSymbol);
    if (!baseAssetId || !quoteAssetId) {
      throw new Error(`Missing assets for market ${market.symbol}`);
    }

    const marketFields = {
      baseAssetId,
      quoteAssetId,
      status: market.status,
      tickSize: market.tickSize,
      stepSize: market.stepSize,
      minQty: market.minQty,
      minNotional: market.minNotional,
      makerFeeRate: market.makerFeeRate,
      takerFeeRate: market.takerFeeRate,
      externalSymbol: market.externalSymbol,
    };

    await prisma.market.upsert({
      where: { symbol: market.symbol },
      update: marketFields,
      create: {
        symbol: market.symbol,
        ...marketFields,
      },
    });
  }

  const feeUser = await prisma.user.upsert({
    where: { email: SYSTEM_FEE_EMAIL },
    update: { status: UserStatus.CLOSED },
    create: {
      email: SYSTEM_FEE_EMAIL,
      passwordHash: DISABLED_PASSWORD_HASH,
      username: "sikka_fees",
      status: UserStatus.CLOSED,
    },
    select: { id: true },
  });

  for (const assetId of assetIdsBySymbol.values()) {
    await prisma.wallet.upsert({
      where: {
        userId_assetId: {
          userId: feeUser.id,
          assetId,
        },
      },
      update: {},
      create: {
        userId: feeUser.id,
        assetId,
      },
    });
  }

  // System liquidity bot account—funded strictly through Deposit + LedgerEntry for zero reconciliation drift
  const mmBotUser = await prisma.user.upsert({
    where: { email: MM_BOT_EMAIL },
    update: { status: UserStatus.ACTIVE },
    create: {
      email: MM_BOT_EMAIL,
      passwordHash: DISABLED_PASSWORD_HASH,
      username: "sikka_mm_bot",
      status: UserStatus.ACTIVE,
    },
    select: { id: true },
  });

  for (const funding of MM_INITIAL_DEPOSITS) {
    await depositService.createDeposit({
      userId: mmBotUser.id,
      ...funding,
    });
  }

  console.log(
    `Seeded ${INITIAL_ASSETS.length} assets, ${INITIAL_MARKETS.length} markets, ${SYSTEM_FEE_EMAIL}, and funded ${MM_BOT_EMAIL}.`,
  );
}

main()
  .catch((error) => {
    console.error("Seed failed:", error);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });

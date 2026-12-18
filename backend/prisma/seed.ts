import crypto from "node:crypto";
import { AssetType, LedgerEntryType, MarketStatus, Prisma, UserStatus, WalletScope } from "@prisma/client";
import prisma from "../src/config/prisma.js";
import { depositService } from "../src/modules/deposit/deposit.service.js";

const SYSTEM_FEE_EMAIL = "fees@sikka.internal";
const MM_BOT_EMAIL = "mm-bot@sikka.internal";
const DISABLED_PASSWORD_HASH =
  "$argon2id$v=19$m=19456,t=2,p=1$kOWqRCgAgB0u44xSDeSuuQ$9s5WDmNfs2zV9VJvJG3obm53nAM/S+k3irOi0+sCG6s";

const INITIAL_ASSETS = [
  {
    symbol: "INR",
    name: "Indian Rupee",
    type: AssetType.FIAT,
    precision: 2,
    minDeposit: "100",
    minWithdrawal: "100",
    isActive: true,
    isVirtual: false,
    canDeposit: true,
    canWithdraw: true,
    logoSymbol: "INR",
  },
  {
    symbol: "USDT",
    name: "Tether USD",
    type: AssetType.CRYPTO,
    precision: 6,
    minDeposit: "10",
    minWithdrawal: "10",
    isActive: true,
    isVirtual: false,
    canDeposit: true,
    canWithdraw: true,
    logoSymbol: "USDT",
  },
  {
    symbol: "VUSD",
    name: "Virtual USD (Demo)",
    type: AssetType.FIAT,
    precision: 2,
    minDeposit: "0",
    minWithdrawal: "0",
    isActive: true,
    isVirtual: true,
    canDeposit: false,
    canWithdraw: false,
    logoSymbol: "USD",
  },
  {
    symbol: "BTC",
    name: "Bitcoin",
    type: AssetType.CRYPTO,
    precision: 8,
    minDeposit: "0.0001",
    minWithdrawal: "0.0005",
    isActive: true,
    isVirtual: false,
    canDeposit: true,
    canWithdraw: true,
    logoSymbol: "BTC",
  },
  {
    symbol: "ETH",
    name: "Ethereum",
    type: AssetType.CRYPTO,
    precision: 18,
    minDeposit: "0.001",
    minWithdrawal: "0.005",
    isActive: true,
    isVirtual: false,
    canDeposit: true,
    canWithdraw: true,
    logoSymbol: "ETH",
  },
  {
    symbol: "SOL",
    name: "Solana",
    type: AssetType.CRYPTO,
    precision: 8,
    minDeposit: "0.01",
    minWithdrawal: "0.05",
    isActive: true,
    isVirtual: false,
    canDeposit: true,
    canWithdraw: true,
    logoSymbol: "SOL",
  },
  {
    symbol: "BNB",
    name: "BNB",
    type: AssetType.CRYPTO,
    precision: 8,
    minDeposit: "0.01",
    minWithdrawal: "0.02",
    isActive: true,
    isVirtual: false,
    canDeposit: true,
    canWithdraw: true,
    logoSymbol: "BNB",
  },
  {
    symbol: "XRP",
    name: "Ripple XRP",
    type: AssetType.CRYPTO,
    precision: 6,
    minDeposit: "1",
    minWithdrawal: "5",
    isActive: true,
    isVirtual: false,
    canDeposit: true,
    canWithdraw: true,
    logoSymbol: "XRP",
  },
  {
    symbol: "ADA",
    name: "Cardano",
    type: AssetType.CRYPTO,
    precision: 6,
    minDeposit: "5",
    minWithdrawal: "10",
    isActive: true,
    isVirtual: false,
    canDeposit: true,
    canWithdraw: true,
    logoSymbol: "ADA",
  },
  {
    symbol: "DOGE",
    name: "Dogecoin",
    type: AssetType.CRYPTO,
    precision: 4,
    minDeposit: "10",
    minWithdrawal: "20",
    isActive: true,
    isVirtual: false,
    canDeposit: true,
    canWithdraw: true,
    logoSymbol: "DOGE",
  },
  {
    symbol: "LTC",
    name: "Litecoin",
    type: AssetType.CRYPTO,
    precision: 8,
    minDeposit: "0.01",
    minWithdrawal: "0.05",
    isActive: true,
    isVirtual: false,
    canDeposit: true,
    canWithdraw: true,
    logoSymbol: "LTC",
  },
];

// Supported pairs verified live against Binance Vision (/api/v3/ticker/24hr + /api/v3/klines)
const CRYPTO_PAIR_SPECS = [
  { baseSymbol: "BTC", tickSize: "0.01", stepSize: "0.00001", minQty: "0.0001", minNotional: "10", externalSymbol: "BTCUSDT" },
  { baseSymbol: "ETH", tickSize: "0.01", stepSize: "0.0001", minQty: "0.001", minNotional: "10", externalSymbol: "ETHUSDT" },
  { baseSymbol: "SOL", tickSize: "0.01", stepSize: "0.001", minQty: "0.01", minNotional: "5", externalSymbol: "SOLUSDT" },
  { baseSymbol: "BNB", tickSize: "0.01", stepSize: "0.001", minQty: "0.01", minNotional: "5", externalSymbol: "BNBUSDT" },
  { baseSymbol: "XRP", tickSize: "0.0001", stepSize: "0.1", minQty: "1", minNotional: "5", externalSymbol: "XRPUSDT" },
  { baseSymbol: "ADA", tickSize: "0.0001", stepSize: "0.1", minQty: "1", minNotional: "5", externalSymbol: "ADAUSDT" },
  { baseSymbol: "DOGE", tickSize: "0.00001", stepSize: "1", minQty: "1", minNotional: "5", externalSymbol: "DOGEUSDT" },
  { baseSymbol: "LTC", tickSize: "0.01", stepSize: "0.001", minQty: "0.01", minNotional: "5", externalSymbol: "LTCUSDT" },
];

const INITIAL_MARKETS = CRYPTO_PAIR_SPECS.flatMap((spec) => [
  {
    symbol: `${spec.baseSymbol}_USDT`,
    scope: WalletScope.STANDARD,
    baseSymbol: spec.baseSymbol,
    quoteSymbol: "USDT",
    status: MarketStatus.TRADING,
    tickSize: spec.tickSize,
    stepSize: spec.stepSize,
    minQty: spec.minQty,
    minNotional: spec.minNotional,
    makerFeeRate: "0.001",
    takerFeeRate: "0.001",
    externalSymbol: spec.externalSymbol,
  },
  {
    symbol: `${spec.baseSymbol}_VUSD`,
    scope: WalletScope.DEMO,
    baseSymbol: spec.baseSymbol,
    quoteSymbol: "VUSD",
    status: MarketStatus.TRADING,
    tickSize: spec.tickSize,
    stepSize: spec.stepSize,
    minQty: spec.minQty,
    minNotional: spec.minNotional,
    makerFeeRate: "0.001",
    takerFeeRate: "0.001",
    externalSymbol: spec.externalSymbol,
  },
]);

const MM_INITIAL_DEPOSITS = [
  { assetSymbol: "USDT", amount: "500000", idempotencyKey: "seed-mm-bot-usdt-v1" },
  { assetSymbol: "BTC", amount: "10", idempotencyKey: "seed-mm-bot-btc-v1" },
  { assetSymbol: "ETH", amount: "100", idempotencyKey: "seed-mm-bot-eth-v1" },
  { assetSymbol: "SOL", amount: "500", idempotencyKey: "seed-mm-bot-sol-v1" },
  { assetSymbol: "BNB", amount: "200", idempotencyKey: "seed-mm-bot-bnb-v1" },
  { assetSymbol: "XRP", amount: "50000", idempotencyKey: "seed-mm-bot-xrp-v1" },
  { assetSymbol: "ADA", amount: "100000", idempotencyKey: "seed-mm-bot-ada-v1" },
  { assetSymbol: "DOGE", amount: "200000", idempotencyKey: "seed-mm-bot-doge-v1" },
  { assetSymbol: "LTC", amount: "500", idempotencyKey: "seed-mm-bot-ltc-v1" },
];

const MM_DEMO_LIQUIDITY = [
  { assetSymbol: "VUSD", amount: "500000", idempotencyKey: "seed-mm-bot-demo-vusd-v1" },
  { assetSymbol: "BTC", amount: "10", idempotencyKey: "seed-mm-bot-demo-btc-v1" },
  { assetSymbol: "ETH", amount: "100", idempotencyKey: "seed-mm-bot-demo-eth-v1" },
  { assetSymbol: "SOL", amount: "500", idempotencyKey: "seed-mm-bot-demo-sol-v1" },
  { assetSymbol: "BNB", amount: "200", idempotencyKey: "seed-mm-bot-demo-bnb-v1" },
  { assetSymbol: "XRP", amount: "50000", idempotencyKey: "seed-mm-bot-demo-xrp-v1" },
  { assetSymbol: "ADA", amount: "100000", idempotencyKey: "seed-mm-bot-demo-ada-v1" },
  { assetSymbol: "DOGE", amount: "200000", idempotencyKey: "seed-mm-bot-demo-doge-v1" },
  { assetSymbol: "LTC", amount: "500", idempotencyKey: "seed-mm-bot-demo-ltc-v1" },
];

async function seedDemoBotBalance(
  userId: string,
  assetId: string,
  assetSymbol: string,
  amountStr: string,
  idempotencyKey: string,
) {
  const amount = new Prisma.Decimal(amountStr);
  const now = new Date();

  await prisma.$transaction(async (tx) => {
    const existingEntry = await tx.ledgerEntry.findUnique({
      where: { idempotencyKey },
      select: { id: true },
    });
    if (existingEntry) {
      return;
    }

    await tx.$executeRaw`
      INSERT INTO "wallets" ("id", "user_id", "asset_id", "scope", "available", "locked", "created_at", "updated_at")
      VALUES (${crypto.randomUUID()}, ${userId}, ${assetId}, 'DEMO'::"WalletScope", 0, 0, ${now}, ${now})
      ON CONFLICT ("user_id", "asset_id", "scope") DO NOTHING
    `;

    const walletRows = await tx.$queryRaw<
      Array<{ id: string; available: Prisma.Decimal; locked: Prisma.Decimal }>
    >`
      SELECT "id", "available", "locked"
      FROM "wallets"
      WHERE "user_id" = ${userId}
        AND "asset_id" = ${assetId}
        AND "scope" = 'DEMO'::"WalletScope"
      FOR UPDATE
    `;

    const walletRow = walletRows[0];
    if (!walletRow) {
      throw new Error(`DEMO wallet missing for bot seed ${assetSymbol}`);
    }

    const availableAfter = new Prisma.Decimal(walletRow.available).plus(amount);
    const lockedAfter = new Prisma.Decimal(walletRow.locked);

    await tx.wallet.update({
      where: { id: walletRow.id },
      data: { available: availableAfter },
    });

    await tx.ledgerEntry.create({
      data: {
        transactionId: crypto.randomUUID(),
        walletId: walletRow.id,
        entryType: LedgerEntryType.WELCOME_BONUS,
        availableDelta: amount,
        lockedDelta: new Prisma.Decimal(0),
        availableAfter,
        lockedAfter,
        referenceType: "DEMO_SEED",
        referenceId: walletRow.id,
        idempotencyKey,
        description: `Seeded ${amount.toFixed()} ${assetSymbol} demo liquidity for market maker`,
      },
    });
  });
}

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
        isVirtual: asset.isVirtual,
        canDeposit: asset.canDeposit,
        canWithdraw: asset.canWithdraw,
        logoSymbol: asset.logoSymbol,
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
      scope: market.scope,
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

  for (const asset of INITIAL_ASSETS) {
    const assetId = assetIdsBySymbol.get(asset.symbol)!;
    const scopes = asset.isVirtual ? [WalletScope.DEMO] : [WalletScope.STANDARD, WalletScope.DEMO];

    for (const scope of scopes) {
      await prisma.wallet.upsert({
        where: {
          userId_assetId_scope: {
            userId: feeUser.id,
            assetId,
            scope,
          },
        },
        update: {},
        create: {
          userId: feeUser.id,
          assetId,
          scope,
        },
      });
    }
  }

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

  for (const demoFunding of MM_DEMO_LIQUIDITY) {
    const assetId = assetIdsBySymbol.get(demoFunding.assetSymbol);
    if (!assetId) {
      throw new Error(`Missing demo asset ${demoFunding.assetSymbol}`);
    }
    await seedDemoBotBalance(
      mmBotUser.id,
      assetId,
      demoFunding.assetSymbol,
      demoFunding.amount,
      demoFunding.idempotencyKey,
    );
  }

  console.log(
    `Seeded ${INITIAL_ASSETS.length} assets, ${INITIAL_MARKETS.length} markets (STANDARD + DEMO), ${SYSTEM_FEE_EMAIL}, and funded ${MM_BOT_EMAIL}.`,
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

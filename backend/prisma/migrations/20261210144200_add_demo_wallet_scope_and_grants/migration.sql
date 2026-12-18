-- CreateEnum
CREATE TYPE "WalletScope" AS ENUM ('STANDARD', 'DEMO');

-- AlterEnum
ALTER TYPE "LedgerEntryType" ADD VALUE 'WELCOME_BONUS';

-- DropIndex
DROP INDEX "markets_base_asset_id_quote_asset_id_key";

-- DropIndex
DROP INDEX "wallets_user_id_asset_id_key";

-- DropIndex
DROP INDEX "wallets_user_id_idx";

-- AlterTable
ALTER TABLE "assets" ADD COLUMN     "can_deposit" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN     "can_withdraw" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN     "is_virtual" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "logo_symbol" TEXT;

-- AlterTable
ALTER TABLE "markets" ADD COLUMN     "scope" "WalletScope" NOT NULL DEFAULT 'STANDARD';

-- AlterTable
ALTER TABLE "wallets" ADD COLUMN     "scope" "WalletScope" NOT NULL DEFAULT 'STANDARD';

-- CreateTable
CREATE TABLE "demo_grants" (
    "id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "wallet_id" TEXT NOT NULL,
    "asset_id" TEXT NOT NULL,
    "amount" DECIMAL(36,18) NOT NULL,
    "reason" TEXT NOT NULL DEFAULT 'WELCOME_BONUS',
    "idempotency_key" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "demo_grants_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "demo_grants_user_id_key" ON "demo_grants"("user_id");

-- CreateIndex
CREATE UNIQUE INDEX "demo_grants_idempotency_key_key" ON "demo_grants"("idempotency_key");

-- CreateIndex
CREATE INDEX "demo_grants_wallet_id_idx" ON "demo_grants"("wallet_id");

-- CreateIndex
CREATE INDEX "markets_scope_idx" ON "markets"("scope");

-- CreateIndex
CREATE UNIQUE INDEX "markets_base_asset_id_quote_asset_id_scope_key" ON "markets"("base_asset_id", "quote_asset_id", "scope");

-- CreateIndex
CREATE INDEX "wallets_user_id_scope_idx" ON "wallets"("user_id", "scope");

-- CreateIndex
CREATE UNIQUE INDEX "wallets_user_id_asset_id_scope_key" ON "wallets"("user_id", "asset_id", "scope");

-- AddForeignKey
ALTER TABLE "demo_grants" ADD CONSTRAINT "demo_grants_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "demo_grants" ADD CONSTRAINT "demo_grants_wallet_id_fkey" FOREIGN KEY ("wallet_id") REFERENCES "wallets"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "demo_grants" ADD CONSTRAINT "demo_grants_asset_id_fkey" FOREIGN KEY ("asset_id") REFERENCES "assets"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Financial & Demo Isolation Guard Constraints
ALTER TABLE "demo_grants" ADD CONSTRAINT "demo_grants_positive_amount" CHECK ("amount" > 0);
ALTER TABLE "assets" ADD CONSTRAINT "assets_virtual_not_transferable" CHECK (NOT ("is_virtual" AND ("can_deposit" OR "can_withdraw")));

-- CreateEnum
CREATE TYPE "AssetType" AS ENUM ('FIAT', 'CRYPTO');

-- CreateEnum
CREATE TYPE "LedgerEntryType" AS ENUM ('DEPOSIT', 'WITHDRAWAL_LOCK', 'WITHDRAWAL_COMPLETE', 'WITHDRAWAL_RELEASE', 'ORDER_LOCK', 'ORDER_UNLOCK', 'TRADE_DEBIT', 'TRADE_CREDIT', 'FEE', 'ADJUSTMENT');

-- CreateTable
CREATE TABLE "assets" (
    "id" TEXT NOT NULL,
    "symbol" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "type" "AssetType" NOT NULL,
    "precision" INTEGER NOT NULL,
    "min_deposit" DECIMAL(36,18) NOT NULL DEFAULT 0,
    "min_withdrawal" DECIMAL(36,18) NOT NULL DEFAULT 0,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "assets_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "wallets" (
    "id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "asset_id" TEXT NOT NULL,
    "available" DECIMAL(36,18) NOT NULL DEFAULT 0,
    "locked" DECIMAL(36,18) NOT NULL DEFAULT 0,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "wallets_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ledger_entries" (
    "id" TEXT NOT NULL,
    "transaction_id" TEXT NOT NULL,
    "wallet_id" TEXT NOT NULL,
    "entry_type" "LedgerEntryType" NOT NULL,
    "available_delta" DECIMAL(36,18) NOT NULL DEFAULT 0,
    "locked_delta" DECIMAL(36,18) NOT NULL DEFAULT 0,
    "available_after" DECIMAL(36,18) NOT NULL,
    "locked_after" DECIMAL(36,18) NOT NULL,
    "reference_type" TEXT NOT NULL,
    "reference_id" TEXT NOT NULL,
    "idempotency_key" TEXT NOT NULL,
    "description" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ledger_entries_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "assets_symbol_key" ON "assets"("symbol");

-- CreateIndex
CREATE INDEX "assets_is_active_idx" ON "assets"("is_active");

-- CreateIndex
CREATE INDEX "wallets_user_id_idx" ON "wallets"("user_id");

-- CreateIndex
CREATE INDEX "wallets_asset_id_idx" ON "wallets"("asset_id");

-- CreateIndex
CREATE UNIQUE INDEX "wallets_user_id_asset_id_key" ON "wallets"("user_id", "asset_id");

-- CreateIndex
CREATE UNIQUE INDEX "ledger_entries_idempotency_key_key" ON "ledger_entries"("idempotency_key");

-- CreateIndex
CREATE INDEX "ledger_entries_wallet_id_created_at_idx" ON "ledger_entries"("wallet_id", "created_at");

-- CreateIndex
CREATE INDEX "ledger_entries_transaction_id_idx" ON "ledger_entries"("transaction_id");

-- CreateIndex
CREATE INDEX "ledger_entries_reference_type_reference_id_idx" ON "ledger_entries"("reference_type", "reference_id");

-- AddForeignKey
ALTER TABLE "wallets" ADD CONSTRAINT "wallets_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "wallets" ADD CONSTRAINT "wallets_asset_id_fkey" FOREIGN KEY ("asset_id") REFERENCES "assets"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ledger_entries" ADD CONSTRAINT "ledger_entries_wallet_id_fkey" FOREIGN KEY ("wallet_id") REFERENCES "wallets"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- Financial Integrity Constraints (PostgreSQL CHECK)
ALTER TABLE "wallets"
  ADD CONSTRAINT "wallets_available_nonnegative" CHECK ("available" >= 0),
  ADD CONSTRAINT "wallets_locked_nonnegative" CHECK ("locked" >= 0);

ALTER TABLE "ledger_entries"
  ADD CONSTRAINT "ledger_entry_has_movement" CHECK ("available_delta" <> 0 OR "locked_delta" <> 0);

ALTER TABLE "assets"
  ADD CONSTRAINT "assets_precision_range" CHECK ("precision" >= 0 AND "precision" <= 18),
  ADD CONSTRAINT "assets_min_deposit_nonnegative" CHECK ("min_deposit" >= 0),
  ADD CONSTRAINT "assets_min_withdrawal_nonnegative" CHECK ("min_withdrawal" >= 0),
  ADD CONSTRAINT "assets_symbol_uppercase" CHECK ("symbol" = UPPER("symbol"));

-- Append-Only Ledger Enforcement (Block UPDATE and DELETE at DB engine level)
CREATE OR REPLACE FUNCTION prevent_ledger_mutation()
RETURNS TRIGGER AS $$
BEGIN
  RAISE EXCEPTION 'ledger_entries is append-only: % operations are forbidden', TG_OP;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_ledger_entries_append_only
BEFORE UPDATE OR DELETE ON "ledger_entries"
FOR EACH ROW
EXECUTE FUNCTION prevent_ledger_mutation();

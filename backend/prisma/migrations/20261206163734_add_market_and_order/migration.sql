-- CreateEnum
CREATE TYPE "MarketStatus" AS ENUM ('TRADING', 'CANCEL_ONLY', 'HALTED');

-- CreateEnum
CREATE TYPE "OrderSide" AS ENUM ('BUY', 'SELL');

-- CreateEnum
CREATE TYPE "OrderType" AS ENUM ('LIMIT');

-- CreateEnum
CREATE TYPE "OrderStatus" AS ENUM ('OPEN', 'PARTIALLY_FILLED', 'FILLED', 'CANCELLED', 'REJECTED');

-- CreateTable
CREATE TABLE "markets" (
    "id" TEXT NOT NULL,
    "symbol" TEXT NOT NULL,
    "base_asset_id" TEXT NOT NULL,
    "quote_asset_id" TEXT NOT NULL,
    "status" "MarketStatus" NOT NULL DEFAULT 'TRADING',
    "tick_size" DECIMAL(36,18) NOT NULL,
    "step_size" DECIMAL(36,18) NOT NULL,
    "min_qty" DECIMAL(36,18) NOT NULL,
    "min_notional" DECIMAL(36,18) NOT NULL,
    "maker_fee_rate" DECIMAL(36,18) NOT NULL,
    "taker_fee_rate" DECIMAL(36,18) NOT NULL,
    "external_symbol" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "markets_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "orders" (
    "id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "market_id" TEXT NOT NULL,
    "side" "OrderSide" NOT NULL,
    "type" "OrderType" NOT NULL DEFAULT 'LIMIT',
    "status" "OrderStatus" NOT NULL DEFAULT 'OPEN',
    "price" DECIMAL(36,18) NOT NULL,
    "quantity" DECIMAL(36,18) NOT NULL,
    "filled_quantity" DECIMAL(36,18) NOT NULL DEFAULT 0,
    "locked_asset_id" TEXT NOT NULL,
    "locked_amount" DECIMAL(36,18) NOT NULL,
    "remaining_locked_amount" DECIMAL(36,18) NOT NULL,
    "idempotency_key" TEXT NOT NULL,
    "cancelled_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "orders_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "markets_symbol_key" ON "markets"("symbol");

-- CreateIndex
CREATE INDEX "markets_status_idx" ON "markets"("status");

-- CreateIndex
CREATE UNIQUE INDEX "markets_base_asset_id_quote_asset_id_key" ON "markets"("base_asset_id", "quote_asset_id");

-- CreateIndex
CREATE INDEX "orders_user_id_created_at_idx" ON "orders"("user_id", "created_at");

-- CreateIndex
CREATE INDEX "orders_market_id_status_side_price_idx" ON "orders"("market_id", "status", "side", "price");

-- CreateIndex
CREATE UNIQUE INDEX "orders_user_id_idempotency_key_key" ON "orders"("user_id", "idempotency_key");

-- AddForeignKey
ALTER TABLE "markets" ADD CONSTRAINT "markets_base_asset_id_fkey" FOREIGN KEY ("base_asset_id") REFERENCES "assets"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "markets" ADD CONSTRAINT "markets_quote_asset_id_fkey" FOREIGN KEY ("quote_asset_id") REFERENCES "assets"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "orders" ADD CONSTRAINT "orders_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "orders" ADD CONSTRAINT "orders_market_id_fkey" FOREIGN KEY ("market_id") REFERENCES "markets"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "orders" ADD CONSTRAINT "orders_locked_asset_id_fkey" FOREIGN KEY ("locked_asset_id") REFERENCES "assets"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Market & Order Integrity Constraints (PostgreSQL CHECK)
ALTER TABLE "markets"
  ADD CONSTRAINT "markets_no_self_pair" CHECK ("base_asset_id" <> "quote_asset_id"),
  ADD CONSTRAINT "markets_positive_filters" CHECK ("tick_size" > 0 AND "step_size" > 0 AND "min_qty" > 0 AND "min_notional" > 0),
  ADD CONSTRAINT "markets_fee_rate_bounds" CHECK ("maker_fee_rate" >= 0 AND "taker_fee_rate" >= 0 AND "maker_fee_rate" < 0.1 AND "taker_fee_rate" < 0.1),
  ADD CONSTRAINT "markets_symbol_uppercase" CHECK ("symbol" = UPPER("symbol"));

ALTER TABLE "orders"
  ADD CONSTRAINT "orders_positive_price_quantity" CHECK ("price" > 0 AND "quantity" > 0),
  ADD CONSTRAINT "orders_filled_quantity_bounds" CHECK ("filled_quantity" >= 0 AND "filled_quantity" <= "quantity"),
  ADD CONSTRAINT "orders_locked_amount_bounds" CHECK ("locked_amount" > 0 AND "remaining_locked_amount" >= 0 AND "remaining_locked_amount" <= "locked_amount");

-- DropIndex
DROP INDEX "orders_market_id_status_side_price_idx";

-- AlterTable
ALTER TABLE "orders" ADD COLUMN     "sequence" BIGSERIAL NOT NULL;

-- CreateTable
CREATE TABLE "trades" (
    "id" TEXT NOT NULL,
    "market_id" TEXT NOT NULL,
    "buy_order_id" TEXT NOT NULL,
    "sell_order_id" TEXT NOT NULL,
    "buyer_id" TEXT NOT NULL,
    "seller_id" TEXT NOT NULL,
    "maker_order_id" TEXT NOT NULL,
    "taker_order_id" TEXT NOT NULL,
    "price" DECIMAL(36,18) NOT NULL,
    "quantity" DECIMAL(36,18) NOT NULL,
    "quote_amount" DECIMAL(36,18) NOT NULL,
    "buyer_fee" DECIMAL(36,18) NOT NULL,
    "seller_fee" DECIMAL(36,18) NOT NULL,
    "sequence" BIGSERIAL NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "trades_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "trades_sequence_key" ON "trades"("sequence");

-- CreateIndex
CREATE INDEX "trades_market_id_sequence_idx" ON "trades"("market_id", "sequence");

-- CreateIndex
CREATE INDEX "trades_buyer_id_created_at_idx" ON "trades"("buyer_id", "created_at");

-- CreateIndex
CREATE INDEX "trades_seller_id_created_at_idx" ON "trades"("seller_id", "created_at");

-- CreateIndex
CREATE INDEX "orders_market_id_status_side_price_sequence_idx" ON "orders"("market_id", "status", "side", "price", "sequence");

-- AddForeignKey
ALTER TABLE "trades" ADD CONSTRAINT "trades_market_id_fkey" FOREIGN KEY ("market_id") REFERENCES "markets"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "trades" ADD CONSTRAINT "trades_buy_order_id_fkey" FOREIGN KEY ("buy_order_id") REFERENCES "orders"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "trades" ADD CONSTRAINT "trades_sell_order_id_fkey" FOREIGN KEY ("sell_order_id") REFERENCES "orders"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "trades" ADD CONSTRAINT "trades_maker_order_id_fkey" FOREIGN KEY ("maker_order_id") REFERENCES "orders"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "trades" ADD CONSTRAINT "trades_taker_order_id_fkey" FOREIGN KEY ("taker_order_id") REFERENCES "orders"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "trades" ADD CONSTRAINT "trades_buyer_id_fkey" FOREIGN KEY ("buyer_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "trades" ADD CONSTRAINT "trades_seller_id_fkey" FOREIGN KEY ("seller_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Trade Integrity Constraints (PostgreSQL CHECK)
ALTER TABLE "trades"
  ADD CONSTRAINT "trades_positive_amounts" CHECK ("price" > 0 AND "quantity" > 0 AND "quote_amount" > 0),
  ADD CONSTRAINT "trades_nonnegative_fees" CHECK ("buyer_fee" >= 0 AND "seller_fee" >= 0),
  ADD CONSTRAINT "trades_no_self_trade" CHECK ("buy_order_id" <> "sell_order_id" AND "buyer_id" <> "seller_id"),
  ADD CONSTRAINT "trades_maker_taker_distinct" CHECK ("maker_order_id" <> "taker_order_id");

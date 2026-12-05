/*
  Warnings:

  - You are about to drop the column `asset_id` on the `deposits` table. All the data in the column will be lost.

*/
-- DropForeignKey
ALTER TABLE "deposits" DROP CONSTRAINT "deposits_asset_id_fkey";

-- AlterTable
ALTER TABLE "deposits" DROP COLUMN "asset_id";

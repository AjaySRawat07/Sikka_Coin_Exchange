import prisma from "../../../src/config/prisma.js";
import { bookRegistry } from "../../../src/modules/matching/book-registry.js";
import { assertTestDatabase } from "./env-guard.js";

export async function resetTestDatabase(): Promise<void> {
  assertTestDatabase();
  bookRegistry.clearAll();

  await prisma.$executeRawUnsafe(`
    TRUNCATE TABLE
      "trades",
      "orders",
      "markets",
      "ledger_entries",
      "demo_grants",
      "withdrawals",
      "deposits",
      "wallets",
      "sessions",
      "email_delivery_logs",
      "email_verification_tokens",
      "users",
      "assets"
    RESTART IDENTITY CASCADE
  `);
}

import prisma, { connectDB } from "../config/prisma.js";
import { walletReconciliationService } from "../modules/wallet/wallet.reconciliation.js";

async function main() {
  await connectDB();
  const mismatched = await walletReconciliationService.findMismatchedWallets();

  if (mismatched.length === 0) {
    console.log("OK: 0 mismatched wallets — ACID append-only ledger is 100% balanced.");
    await prisma.$disconnect();
    process.exit(0);
  }

  console.error(`DRIFT DETECTED: ${mismatched.length} wallet(s) failed reconciliation:`);
  for (const report of mismatched) {
    console.error(
      `  wallet=${report.walletId} asset=${report.assetSymbol} availDrift=${report.availableDrift.toFixed()} lockedDrift=${report.lockedDrift.toFixed()}`,
    );
  }
  await prisma.$disconnect();
  process.exit(1);
}

main().catch(async (err) => {
  console.error("Reconciliation error:", err);
  await prisma.$disconnect();
  process.exit(1);
});

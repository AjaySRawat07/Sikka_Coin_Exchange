import { walletReconciliationService } from "../modules/wallet/wallet.reconciliation.js";
import { logger } from "./logger.js";
import { ledgerDriftWalletsGauge } from "./metrics.js";

const DEFAULT_AUDIT_INTERVAL_MS = 5 * 60 * 1000; // 5 minutes

export class LedgerAuditorWorker {
  private readonly intervalMs: number;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private inFlight: Promise<number> | null = null;
  private running = false;

  constructor(intervalMs = DEFAULT_AUDIT_INTERVAL_MS) {
    this.intervalMs = intervalMs;
  }

  start(): void {
    if (this.running || process.env.NODE_ENV === "test") {
      return;
    }
    this.running = true;
    this.scheduleNext(2_000);
  }

  async stop(): Promise<void> {
    this.running = false;
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = null;
    }
    if (this.inFlight) {
      await this.inFlight;
    }
  }

  async runAuditOnce(): Promise<number> {
    try {
      const mismatched = await walletReconciliationService.findMismatchedWallets();
      const count = mismatched.length;
      ledgerDriftWalletsGauge.set(count);

      if (count > 0) {
        logger.error(
          {
            driftWalletCount: count,
            walletIds: mismatched.slice(0, 10).map((m) => m.walletId),
          },
          "CRITICAL: Ledger reconciliation detected wallet balance drift",
        );
      } else {
        logger.info({ driftWalletCount: 0 }, "Ledger reconciliation audit passed (0 drift)");
      }

      return count;
    } catch (err) {
      logger.warn(
        { err: err instanceof Error ? err.message : String(err) },
        "Scheduled ledger reconciliation audit encountered an error",
      );
      return -1;
    }
  }

  private scheduleNext(delayMs: number): void {
    if (!this.running) return;
    this.timer = setTimeout(() => {
      this.timer = null;
      this.inFlight = this.runAuditOnce().finally(() => {
        this.inFlight = null;
        if (this.running) {
          this.scheduleNext(this.intervalMs);
        }
      });
    }, delayMs);
    this.timer.unref();
  }
}

export const ledgerAuditorWorker = new LedgerAuditorWorker();

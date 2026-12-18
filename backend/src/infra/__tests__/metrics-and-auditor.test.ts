import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import request from "supertest";

const mockFindMismatched = vi.hoisted(() => vi.fn());

vi.mock("../../modules/wallet/wallet.reconciliation.js", () => ({
  walletReconciliationService: {
    findMismatchedWallets: mockFindMismatched,
  },
}));

import app from "../../app.js";
import { LedgerAuditorWorker } from "../ledger-auditor.worker.js";
import { matchingEngineDurationMs } from "../metrics.js";

describe("Prometheus /metrics & Automated Ledger Drift Auditor", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("updates sikka_ledger_drift_wallets to 0 on clean audit and exposes all 6 custom Sikka metrics", async () => {
    mockFindMismatched.mockResolvedValueOnce([]);
    const auditor = new LedgerAuditorWorker(60_000);
    const driftCount = await auditor.runAuditOnce();
    expect(driftCount).toBe(0);

    matchingEngineDurationMs.observe({ market_id: "mkt-btc-vusd" }, 0.42);

    // Trigger at least one normal HTTP route so http_request_duration_seconds has a sample
    await request(app).get("/");

    const res = await request(app).get("/metrics");
    expect(res.status).toBe(200);
    expect(res.headers["content-type"]).toContain("text/plain");
    expect(res.text).toContain("sikka_http_request_duration_seconds");
    expect(res.text).toContain("sikka_matching_engine_duration_ms");
    expect(res.text).toContain("sikka_ws_active_connections");
    expect(res.text).toContain("sikka_binance_oracle_stale_symbols");
    expect(res.text).toContain("sikka_redis_cache_hits_total");
    expect(res.text).toContain("sikka_redis_cache_misses_total");
    expect(res.text).toContain("sikka_ledger_drift_wallets 0");
  });

  it("protects /metrics when METRICS_BEARER_TOKEN is configured", async () => {
    vi.stubEnv("METRICS_BEARER_TOKEN", "prom-secret-token");

    const denied = await request(app).get("/metrics");
    expect(denied.status).toBe(403);

    const allowed = await request(app)
      .get("/metrics")
      .set("Authorization", "Bearer prom-secret-token");
    expect(allowed.status).toBe(200);
  });
});

import type { Request, Response, NextFunction } from "express";
import client from "prom-client";

export const metricsRegistry = new client.Registry();

client.collectDefaultMetrics({
  register: metricsRegistry,
  prefix: "sikka_node_",
});

export const httpRequestDurationSeconds = new client.Histogram({
  name: "sikka_http_request_duration_seconds",
  help: "HTTP request latency in seconds by method, route, and status code",
  labelNames: ["method", "route", "status_code"] as const,
  buckets: [0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5],
  registers: [metricsRegistry],
});

export const matchingEngineDurationMs = new client.Histogram({
  name: "sikka_matching_engine_duration_ms",
  help: "Execution latency in milliseconds inside BookRegistry.runSerialized",
  labelNames: ["market_id"] as const,
  buckets: [0.1, 0.5, 1, 2.5, 5, 10, 25, 50, 100, 250],
  registers: [metricsRegistry],
});

export const wsActiveConnectionsGauge = new client.Gauge({
  name: "sikka_ws_active_connections",
  help: "Active WebSocket client count connected to /ws",
  registers: [metricsRegistry],
});

export const binanceOracleStaleSymbolsGauge = new client.Gauge({
  name: "sikka_binance_oracle_stale_symbols",
  help: "Number of configured Binance market symbols currently marked stale (>15s)",
  registers: [metricsRegistry],
});

export const redisCacheHitsTotal = new client.Counter({
  name: "sikka_redis_cache_hits_total",
  help: "Total Redis cache hits across klines and AI responses",
  labelNames: ["cache"] as const,
  registers: [metricsRegistry],
});

export const redisCacheMissesTotal = new client.Counter({
  name: "sikka_redis_cache_misses_total",
  help: "Total Redis cache misses across klines and AI responses",
  labelNames: ["cache"] as const,
  registers: [metricsRegistry],
});

export const ledgerDriftWalletsGauge = new client.Gauge({
  name: "sikka_ledger_drift_wallets",
  help: "Count of wallets whose balance differs from append-only ledger sum (must remain 0)",
  registers: [metricsRegistry],
});

// Initialize critical zero-drift gauge at boot
ledgerDriftWalletsGauge.set(0);
wsActiveConnectionsGauge.set(0);
binanceOracleStaleSymbolsGauge.set(0);

function normalizeMetricRoute(req: Request): string {
  if (req.route?.path) {
    const base = req.baseUrl || "";
    const routePath = typeof req.route.path === "string" ? req.route.path : "";
    return `${base}${routePath}` || "/";
  }
  const rawPath = (req.path || "/").split("?")[0] ?? "/";
  return rawPath
    .replace(/\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi, "/:id")
    .replace(/\/[A-Z0-9]{2,10}_[A-Z0-9]{2,10}/gi, "/:symbol");
}

export function metricsHttpMiddleware(
  req: Request,
  res: Response,
  next: NextFunction,
): void {
  if (req.path === "/metrics") {
    next();
    return;
  }

  const startNs = process.hrtime.bigint();
  res.on("finish", () => {
    const elapsedSec = Number(process.hrtime.bigint() - startNs) / 1e9;
    httpRequestDurationSeconds.observe(
      {
        method: req.method,
        route: normalizeMetricRoute(req),
        status_code: String(res.statusCode),
      },
      elapsedSec,
    );
  });
  next();
}

function isInternalOrAuthorizedScrape(req: Request): boolean {
  const expectedToken = process.env.METRICS_BEARER_TOKEN?.trim();
  if (expectedToken) {
    const auth = req.headers.authorization;
    return auth === `Bearer ${expectedToken}`;
  }

  if (process.env.NODE_ENV !== "production") {
    return true;
  }

  // Allow loopback and RFC1918 Docker bridge networks (Prometheus container)
  const ip = (req.socket.remoteAddress ?? req.ip ?? "").replace(/^::ffff:/, "");
  return (
    ip === "127.0.0.1" ||
    ip === "::1" ||
    ip.startsWith("10.") ||
    ip.startsWith("192.168.") ||
    /^172\.(1[6-9]|2\d|3[0-1])\./.test(ip)
  );
}

export async function metricsRouteHandler(
  req: Request,
  res: Response,
): Promise<void> {
  if (!isInternalOrAuthorizedScrape(req)) {
    res.status(403).json({
      success: false,
      message: "Metrics endpoint is restricted to internal monitoring networks",
    });
    return;
  }

  res.setHeader("Content-Type", metricsRegistry.contentType);
  res.status(200).send(await metricsRegistry.metrics());
}

import http from "node:http";
import app from "./app.js";
import prisma, { connectDB } from "./config/prisma.js";
import { redisClient } from "./config/redis.js";
import { ledgerAuditorWorker } from "./infra/ledger-auditor.worker.js";
import { logger } from "./infra/logger.js";
import { matchingEngineDurationMs } from "./infra/metrics.js";
import { attachRedisEventBusBridge, closeRedis } from "./infra/redis.js";
import { binanceOracle } from "./modules/market-data/binance-oracle.client.js";
import { marketMakerWorker } from "./modules/market-maker/market-maker.worker.js";
import { bookRegistry } from "./modules/matching/book-registry.js";
import { eventBus } from "./modules/realtime/event-bus.js";
import { realtimeWsServer } from "./modules/realtime/ws.server.js";
import { tradeService } from "./modules/trade/trade.service.js";

const port = process.env.PORT || 8080;

async function startServer() {
  await connectDB();

  bookRegistry.setLatencyObserver((marketId, durationMs) => {
    matchingEngineDurationMs.observe({ market_id: marketId }, durationMs);
  });

  const hydratedCount = await tradeService.hydrateBooks();
  logger.info({ hydratedOrders: hydratedCount }, "Order books hydrated from PostgreSQL");

  const detachRedisBridge = await attachRedisEventBusBridge(eventBus);

  const server = http.createServer(app);
  await realtimeWsServer.attach(server);

  await binanceOracle.loadConfiguredSymbols();
  binanceOracle.start();
  await marketMakerWorker.start();
  ledgerAuditorWorker.start();

  server.listen(port, () => {
    logger.info({ port: Number(port) }, "Sikka Exchange backend listening");
  });

  const shutdown = async () => {
    logger.info("Graceful shutdown initiated");
    await ledgerAuditorWorker.stop();
    await marketMakerWorker.stop();
    await binanceOracle.stop();
    await realtimeWsServer.close();
    await detachRedisBridge();
    await closeRedis();
    server.close(() => {
      void redisClient
        .disconnect()
        .finally(() => prisma.$disconnect())
        .finally(() => process.exit(0));
    });
  };

  process.once("SIGINT", () => void shutdown());
  process.once("SIGTERM", () => void shutdown());
}

startServer().catch((err) => {
  logger.fatal({ err }, "Server failed to start");
  process.exit(1);
});

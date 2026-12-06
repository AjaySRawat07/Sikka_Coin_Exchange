import http from "node:http";
import app from "./app.js";
import prisma, { connectDB } from "./config/prisma.js";
import { binanceOracle } from "./modules/market-data/binance-oracle.client.js";
import { marketMakerWorker } from "./modules/market-maker/market-maker.worker.js";
import { realtimeWsServer } from "./modules/realtime/ws.server.js";
import { tradeService } from "./modules/trade/trade.service.js";

const port = process.env.PORT || 8080;

async function startServer() {
  await connectDB();
  await tradeService.hydrateBooks();

  const server = http.createServer(app);
  await realtimeWsServer.attach(server);

  // Start market-data stream non-blockingly so Express stays available if Binance is unreachable
  binanceOracle.start();
  await marketMakerWorker.start();

  server.listen(port, () => {
    console.log(`🚀 Server listening on port ${port}...`);
  });

  const shutdown = async () => {
    await marketMakerWorker.stop();
    await binanceOracle.stop();
    await realtimeWsServer.close();
    server.close(() => {
      void prisma.$disconnect().finally(() => process.exit(0));
    });
  };

  process.once("SIGINT", () => void shutdown());
  process.once("SIGTERM", () => void shutdown());
}

startServer().catch(() => {
  process.exit(1);
});

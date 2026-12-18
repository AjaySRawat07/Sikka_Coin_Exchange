# Sikka Exchange — System Architecture

## Stack Overview
- **Frontend:** Next.js 16 (App Router, `cacheComponents: true`, `partialPrefetching: true`), React 19, TypeScript (`strict: true`), Tailwind CSS v4, shadcn/ui + selective Aceternity UI, TradingView `lightweight-charts` v5, TanStack Query, Zustand, `decimal.js`.
- **Backend:** Express 5, TypeScript, Node.js, native `ws` WebSocket server attached to HTTP server (`/ws`), Prisma ORM + PostgreSQL 16, `decimal.js`, Nodemailer SMTP transactional email service, `helmet`.
- **Deployment / CI:** Multi-stage Dockerfiles (`backend/Dockerfile`, `frontend/Dockerfile`), `docker-compose.yml` (`postgres`, `redis`, `backend`, `frontend`), GitHub Actions CI (`.github/workflows/ci.yml`).

## Architectural Boundaries
1. **Pure TypeScript Matching Engine (`backend/src/modules/matching/`):** Zero Prisma/Express coupling. Maintains per-market in-memory price-time priority books (`OrderBook` + FIFO queues sorted by monotonic DB `sequence`), maker-price fill calculation, multi-level sweeps, `EXPIRE_TAKER` self-trade prevention, and `BookRegistry` async per-market serialization.
2. **Scoped ACID Financial Ledger (`wallet/`, `deposit/`, `withdrawal/`, `order/`, `trade/`):**
   - `WalletScope.DEMO` isolates virtual `$100,000 VUSD` joining bonuses and demo-pair balances (`*_VUSD`).
   - `WalletScope.STANDARD` isolates simulated spot balances (`INR`, `USDT`, `*_USDT`).
   - All multi-wallet/multi-order settlements lock orders lexicographically, then wallets lexicographically (`SELECT ... FOR UPDATE`), eliminating PostgreSQL `40P01` deadlocks.
3. **Resilient Market Data & Automated Liquidity (`market-data/`, `market-maker/`):**
   - External Binance Vision streams feed an in-memory `TickerStore` (reference oracle only, never source of truth for user balances/trades).
   - `MarketMakerWorker` quotes through `OrderService` cleanly per market `WalletScope` with a cancel-first loop and automatic stale-oracle kill-switch.
4. **Post-Commit Real-Time Streaming (`realtime/`):** WebSocket broadcasts (`orderbook:<SYMBOL>`, `trades:<SYMBOL>`, `ticker:<SYMBOL>`) publish strictly after Postgres transaction commits; frontend `ws-client.ts` includes ref-counted channels, sequence gap detection, exponential backoff, and REST polling fallback.

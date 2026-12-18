# Sikka Exchange — AI Project Context & End-to-End Flow Guide

> **Purpose of this file:** Single-source-of-truth technical blueprint for AI coding assistants and engineers to understand everything built in **Sikka Exchange** up to now, how every layer connects end-to-end, what invariants must never be violated, and what known bugs/gaps currently exist.
>
> **Platform Positioning:** Educational paper-trading and simulated centralized cryptocurrency exchange (CEX). `VUSD` demo balances (`$100,000` welcome bonus) and simulated spot assets represent virtual practice funds with no real monetary value.

---

## 1. Quick Orientation & Tech Stack

### Repository Layout (`/home/daemonajay/Desktop/sikka_exchange`)
- **`backend/`** — Express 5 REST API, native `ws` WebSocket server (`/ws`), pure TypeScript matching engine, double-entry ACID ledger on PostgreSQL 16 (Prisma), Binance Vision market-data oracle, automated market-maker worker, Nodemailer SMTP email service, and 39 unit/integration test suites.
- **`frontend/`** — Next.js 16 App Router trading web app (React 19, Tailwind CSS v4, shadcn/ui, TradingView `lightweight-charts` v5, Three.js WebGL sculpture, TanStack Query, Zustand, `decimal.js`, Vitest + RTL).
- **`docker-compose.yml`**, **`backend/Dockerfile`**, **`frontend/Dockerfile`**, **`.github/workflows/ci.yml`** — Multi-stage container builds and CI pipeline (typecheck, lint, unit tests, PostgreSQL integration tests, production build).
- **Existing Focused Docs:** `ARCHITECTURE.md`, `FINANCIAL_FLOWS.md`, `EMAIL_DELIVERY.md`, `MARKET_DATA.md`, `PROJECT_AUDIT.md`, `PROJECT_STATUS.md`, `IMPLEMENTATION_PLAN.md`, `frontend/AGENTS.md`.
- **Git Note:** The current working tree contains Milestones 1–8 built on top of commit `4552182` (`backend done part-1`).

### Stack & Runtime Matrix
| Layer | Technologies & Exact Versions |
|---|---|
| **Backend Runtime** | Node.js 22 (`"type": "module"`, `tsx`), Express `5.3.0`, TypeScript `5` |
| **Database & ORM** | PostgreSQL `16-alpine`, Prisma `6.19.3`, `DECIMAL(36, 18)` financial precision |
| **Auth & Security** | `argon2` `0.45.2` (Argon2id), `jose` `6.2.18` (HS256 JWT), `cookie-parser`, `helmet` `9.0.0`, `cors`, `express-rate-limit` `8.7.5`, `zod` `4.6.7` |
| **Math, Email & Realtime** | `decimal.js` `10.6.0`, `nodemailer` `10.6.6`, `ws` `8.23.1` |
| **Frontend Core** | Next.js `16.4.6` (`cacheComponents: true`, `partialPrefetching: true`, Turbopack CSS), React `19.3.0`, TypeScript `5` |
| **Frontend State & UI** | TanStack Query `5.108.6`, Zustand `5.1.0`, Tailwind CSS `4.3.3`, shadcn/ui (`radix-nova`), `lightweight-charts` `5.3.0`, `three` `0.187.0`, `motion` `15.0.1`, `react-hook-form`, `cmdk`, `sonner`, `next-themes` |
| **Testing** | Vitest `5.1.1` / `5.1.2`, Supertest, Testing Library (`jsdom`) |
| **Infra** | Docker Compose (`postgres:16-alpine`, `redis:7-alpine`, `backend`, `frontend`). **Important:** Redis is provisioned in `docker-compose.yml` for future horizontal scaling, but `backend/src/` does **not** connect to Redis yet. |

---

## 2. System Architecture & Server Lifecycle

```mermaid
flowchart LR
  subgraph Client["Frontend (Next.js 16 · Port 3000)"]
    UI["App Router Pages\n/ /login /register /verify-email\n/dashboard /wallets /trade/[symbol]"]
    Stores["Zustand Stores\nuseAuthStore · useAccountModeStore\nuseMarketStreamStore"]
    RQ["TanStack Query\nREST Cache + Polling"]
    API["api-client.ts\nBearer JWT + HttpOnly Cookie\nSingle-Flight 401 Refresh"]
    WSC["ws-client.ts\nRef-Counted Public WS\nGap Detection + REST Fallback"]
    UI --> Stores
    UI --> RQ --> API
    UI --> WSC
  end

  subgraph Backend["Backend (Express 5 + ws · Port 8080)"]
    Express["Express REST API\n/api/auth /wallets /deposits /withdrawals\n/markets /orders /trades /health*"]
    WSS["RealtimeWsServer (/ws)\nChannelManager + RealtimeEventBus"]
    Book["BookRegistry + OrderBook + MatchingEngine\n(Pure TS · Per-Market Serialized Queue)"]
    Oracle["BinanceOracleClient + TickerStore\n(@bookTicker + @ticker + /klines)"]
    MM["MarketMakerWorker\n(mm-bot@sikka.internal · 16 Markets)"]
    Email["EmailService (Nodemailer SMTP / Ethereal)"]
    Express --> Book
    MM --> Express
    MM --> Oracle
    Oracle --> WSS
    Book --> WSS
  end

  subgraph External["External & Persistence"]
    PG[("PostgreSQL 16\n10 Models · Append-Only Ledger\nCHECK Constraints · FOR UPDATE Locks")]
    Binance["Binance Vision API\nWS + REST (No API Key)"]
    SMTP["SMTP Server / Ethereal"]
  end

  API -- "HTTP JSON + Cookies" --> Express
  WSC -- "WS /ws (Public Market Data)" --> WSS
  Express --> PG
  Book --> PG
  Oracle --> Binance
  Email --> SMTP
```

### Exact Backend Startup & Shutdown (`backend/src/server.ts`)
1. `connectDB()` (`src/config/prisma.ts`) connects Prisma to PostgreSQL.
2. `tradeService.hydrateBooks()` queries all `OPEN` and `PARTIALLY_FILLED` orders (`ORDER BY sequence ASC`) to rebuild in-memory `OrderBook` instances inside `BookRegistry`.
3. `http.createServer(app)` is created and `realtimeWsServer.attach(server)` mounts `ws` at `/ws`, loads active markets, binds `RealtimeEventBus` listeners, and starts the 30s ping/pong heartbeat.
4. `binanceOracle.loadConfiguredSymbols()` loads distinct non-`HALTED` `Market.externalSymbol` values from Postgres, then `binanceOracle.start()` runs non-blocking REST warm-up + combined WebSocket stream + 45s silence watchdog.
5. `marketMakerWorker.start()` cancels orphaned bot quotes and starts the sequential quoting loop (only active when `ENABLE_MARKET_MAKER === "true"`).
6. `server.listen(PORT || 8080)`. On `SIGINT`/`SIGTERM`, gracefully stops in reverse order: `marketMakerWorker.stop()` → `binanceOracle.stop()` → `realtimeWsServer.close()` → `server.close()` → `prisma.$disconnect()`.

---

## 3. Database Schema, Seed Data & Financial Invariants

### Prisma Models (`backend/prisma/schema.prisma`)
| Model (`@@map`) | Key Columns & Uniques | Role in System |
|---|---|---|
| `User` (`users`) | `id`, `email @unique`, `passwordHash`, `username? @unique`, `status` (`PENDING_VERIFICATION \| ACTIVE \| SUSPENDED \| CLOSED`), `emailVerifiedAt`, `lastLoginAt` | Account identity & lifecycle status. No role enum (`ADMIN`, etc.) exists yet. |
| `EmailVerificationToken` (`email_verification_tokens`) | `userId`, `tokenHash @unique`, `expiresAt`, `consumedAt` | Single-use SHA-256 verification tokens (24h TTL). |
| `EmailDeliveryLog` (`email_delivery_logs`) | `userId?`, `recipient`, `template`, `provider` (`NODEMAILER_SMTP`), `providerMessageId? @unique`, `status` (`QUEUED \| ACCEPTED \| DELIVERED \| BOUNCED \| COMPLAINED \| FAILED \| SUPPRESSED \| SKIPPED`), `errorMessage` | Outbound email delivery audit trail. |
| `Session` (`sessions`) | `userId`, `tokenHash @unique`, `familyId`, `replacedById? @unique`, `expiresAt`, `revokedAt`, `lastUsedAt`, `userAgent`, `ipAddress` | Refresh-token sessions supporting rotation & token-reuse family revocation. |
| `Asset` (`assets`) | `symbol @unique`, `name`, `type` (`FIAT \| CRYPTO`), `precision`, `minDeposit`, `minWithdrawal`, `isActive`, `isVirtual`, `canDeposit`, `canWithdraw`, `logoSymbol` | Supported currencies & virtual/transfer capability flags. |
| `Wallet` (`wallets`) | `@@unique([userId, assetId, scope])`, `scope` (`STANDARD \| DEMO`), `available`, `locked` | User balances strictly isolated per `WalletScope`. |
| `DemoGrant` (`demo_grants`) | `userId @unique`, `walletId`, `assetId`, `amount`, `reason` (`WELCOME_BONUS`), `idempotencyKey @unique` | Guarantees one-time `$100,000.00 VUSD` welcome bonus per user. |
| `LedgerEntry` (`ledger_entries`) | `transactionId`, `walletId`, `entryType` (11 types), `availableDelta`, `lockedDelta`, `availableAfter`, `lockedAfter`, `referenceType`, `referenceId`, `idempotencyKey @unique` | Immutable, append-only accounting log for every balance mutation. |
| `Deposit` (`deposits`) | `@@unique([userId, idempotencyKey])`, `walletId`, `amount`, `status` (`PENDING \| COMPLETED \| FAILED`), `completedAt` | Simulated `STANDARD` deposits (created directly as `COMPLETED`). |
| `Withdrawal` (`withdrawals`) | `@@unique([userId, idempotencyKey])`, `walletId`, `amount`, `destinationAddress`, `status` (`PENDING \| COMPLETED \| FAILED`), `completedAt`, `failedAt` | `STANDARD` withdrawals (lock funds as `PENDING`; settled via internal service methods). |
| `Market` (`markets`) | `symbol @unique`, `@@unique([baseAssetId, quoteAssetId, scope])`, `scope`, `status` (`TRADING \| CANCEL_ONLY \| HALTED`), `tickSize`, `stepSize`, `minQty`, `minNotional`, `makerFeeRate`, `takerFeeRate`, `externalSymbol?` | Trading pair rules, fees, scope (`DEMO` vs `STANDARD`), and Binance symbol mapping. |
| `Order` (`orders`) | `@@unique([userId, idempotencyKey])`, `marketId`, `side` (`BUY \| SELL`), `type` (`LIMIT`), `status` (`OPEN \| PARTIALLY_FILLED \| FILLED \| CANCELLED \| REJECTED`), `price`, `quantity`, `filledQuantity`, `lockedAssetId`, `lockedAmount`, `remainingLockedAmount`, `sequence` (`BigInt` autoincrement) | Limit orders with monotonic price-time priority sequence and exact lock tracking. |
| `Trade` (`trades`) | `marketId`, `buyOrderId`, `sellOrderId`, `buyerId`, `sellerId`, `makerOrderId`, `takerOrderId`, `price`, `quantity`, `quoteAmount`, `buyerFee`, `sellerFee`, `sequence @unique` (`BigInt` autoincrement) | Immutable executed fills linked to maker/taker orders & counterparties. |

### Seeded Data (`backend/prisma/seed.ts`)
- **11 Assets:** `INR` (prec 2), `USDT` (6), `VUSD` (2, `isVirtual=true, canDeposit=false, canWithdraw=false`), `BTC` (8), `ETH` (18), `SOL` (8), `BNB` (8), `XRP` (6), `ADA` (6), `DOGE` (4), `LTC` (8).
- **16 Markets:** 8 base cryptos (`BTC, ETH, SOL, BNB, XRP, ADA, DOGE, LTC`) × 2 scopes:
  - `*_USDT` (`WalletScope.STANDARD`) — e.g. `BTC_USDT`
  - `*_VUSD` (`WalletScope.DEMO`) — e.g. `BTC_VUSD`
  - All 16 markets use `makerFeeRate = 0.001` (0.1%), `takerFeeRate = 0.001` (0.1%), and map `externalSymbol` to Binance (`BTCUSDT`, `ETHUSDT`, etc.).
- **System Users:**
  - `fees@sikka.internal` (`UserStatus.CLOSED`, username `sikka_fees`) — receives trading fees into scope-matched wallets.
  - `mm-bot@sikka.internal` (`UserStatus.ACTIVE`, username `sikka_mm_bot`) — funded in both `STANDARD` (`500,000 USDT` + crypto inventory) and `DEMO` (`500,000 VUSD` + crypto inventory) for automated liquidity.

### Critical Financial & Concurrency Invariants
1. **Append-Only Ledger Trigger:** PostgreSQL trigger `trg_ledger_entries_append_only` (`prevent_ledger_mutation()`) raises an exception on any `UPDATE` or `DELETE` to `ledger_entries`.
2. **PostgreSQL `CHECK` Constraints:** Non-negative `wallets.available` & `locked`; non-zero ledger delta; `assets` virtual assets cannot have `can_deposit` or `can_withdraw`; positive `withdrawals.amount` & non-empty destination; positive `markets` filters & fees `< 0.1`; `orders` `0 <= filled_quantity <= quantity` & `0 <= remaining_locked_amount <= locked_amount`; `trades` forbid self-trades (`buyer_id <> seller_id`, `buy_order_id <> sell_order_id`).
3. **Referential Protection:** All financial foreign keys use `ON DELETE RESTRICT`.
4. **Canonical Lock Hierarchy (Zero Deadlocks):**
   - In-process per-market queue: `BookRegistry.runSerialized(marketId, fn)` serializes all order placements, matches, settlements, and cancels per market.
   - PostgreSQL `FOR UPDATE` order:
     - Trade settlement: **all `orders` rows sorted lexicographically by `orderId` → all `wallets` rows sorted lexicographically by `walletId`**.
     - Order cancel: **`orders` row (`FOR UPDATE OF o`) → `wallets` row**.
     - Withdrawal settlement: **`withdrawals` row → `wallets` row**.
     - Deposit / Withdrawal request / Order place / Demo grant: single `wallets` row `FOR UPDATE`.
5. **Reconciliation (`WalletReconciliationService`):** Runs in `REPEATABLE READ` isolation verifying `wallet.available == SUM(available_delta)` and `wallet.locked == SUM(locked_delta)` with zero drift.
6. **Exact Decimal Precision:** Never use JS `number` for financial math. Backend uses `Prisma.Decimal` + `decimal.js` (`DECIMAL(36, 18)` in DB); frontend sets `Decimal.set({ precision: 40, rounding: Decimal.ROUND_DOWN })`.

---

## 4. End-to-End Project Flows

### Flow 1: Registration, Email Verification, `$100,000 VUSD` Bonus & Auth Sessions
1. **Register (`RegisterForm` → `POST /api/auth/register`):**
   - Frontend checks `GET /api/auth/email-health` on mount to warn local devs if `EMAIL_MODE="live"` lacks SMTP credentials.
   - Backend (`AuthService.register`) validates email/password/username, checks uniqueness, hashes password with Argon2id (`m=19456, t=2, p=1`), creates `User(status: PENDING_VERIFICATION)` + `EmailVerificationToken` (SHA-256 hash of 256-bit `base64url` token, 24h TTL) in one transaction.
   - Post-transaction, `emailService.sendVerificationEmail()` logs `EmailDeliveryLog` (`QUEUED` → `ACCEPTED` / `SKIPPED` / `FAILED`; in `EMAIL_MODE="ethereal"` prints an Ethereal preview URL). SMTP failure never fails registration.
2. **Verify Email & Welcome Bonus (`VerifyEmailCard` → `POST /api/auth/verify-email`):**
   - Auto-submits `?token=` on mount (or accepts manual paste).
   - Backend (`AuthService.verifyEmail`) locks the token row `FOR UPDATE`, validates unused & unexpired, consumes all unconsumed tokens for that user, flips `User.status` to `ACTIVE`, and calls `demoGrantService.grantWelcomeBonusInTx(tx, user.id, now)` **in the same transaction**.
   - `DemoGrantService` ensures `VUSD` asset & user's `DEMO` wallet exist, atomically inserts into `demo_grants` with `ON CONFLICT DO NOTHING RETURNING "id"`, credits `+100000.00 VUSD` to `available`, and inserts a `WELCOME_BONUS` ledger entry.
3. **Login (`LoginForm` → `POST /api/auth/login`):**
   - Always runs `argon2.verify` (uses dummy hash on missing user for timing-attack defense). Blocks `PENDING_VERIFICATION` & `CLOSED` (`403`); allows `ACTIVE` and `SUSPENDED` (read-only).
   - Creates `Session` (7d expiry, new `familyId`), sets `HttpOnly; SameSite=Strict; Path=/api/auth` cookie `refresh_token`, and returns `{ user, accessToken }` (15m HS256 JWT with `sub`, `sid`, `iss`, `aud`).
   - Frontend stores `accessToken` **strictly in memory** inside `src/lib/api-client.ts` (never `localStorage`).
4. **Auth Bootstrap & Automatic 401 Refresh (`AuthBootstrap` → `POST /api/auth/refresh`):**
   - On page load, `<AuthBootstrap>` calls `POST /api/auth/refresh` with `credentials: "include"`.
   - On any `401` from an authenticated endpoint, `api-client.ts` routes concurrent callers through a single-flight `refreshInFlight` Promise so refresh rotation never races.
   - Backend atomically revokes the old session (`updateMany where { id, revokedAt: null }`), creates a replacement in the same `familyId`, and sets `old.replacedById = new.id`. If an already-rotated token is reused or loses the atomic claim race, the **entire `familyId` is revoked** (`401`).
5. **Request Authorization Middlewares:**
   - `authenticate` verifies JWT **and** checks PostgreSQL `sessions` (revoked sessions fail immediately even before 15m JWT expiry). Allows `ACTIVE` and `SUSPENDED`.
   - `requireTradingAccess` enforces `req.auth.status === "ACTIVE"` on financial writes (`POST /deposits`, `POST /withdrawals`, `POST /orders`, `DELETE /orders/:id`).

### Flow 2: Dual-Scope Isolation (`DEMO` vs `STANDARD`) & Mode Switching
- **Backend Scope Model:** There is **no `X-Account-Mode` HTTP header**. Scope is determined by:
  - `?scope=STANDARD|DEMO` on wallet reads (`GET /api/wallets`, `GET /api/wallets/:assetSymbol`).
  - `Market.scope` on orders/trades (`*_VUSD` → `DEMO`, `*_USDT` → `STANDARD`).
  - Hardcoded `STANDARD` on deposits & withdrawals (`VUSD` and `DEMO` wallets are strictly blocked from deposit/withdrawal).
- **Frontend Mode Sync (`useAccountModeStore` in `frontend/src/stores/account-mode-store.ts`):**
  - Persists `mode` (`"DEMO"` default or `"STANDARD"`), `uiStyle` (`"obsidian" | "stealth" | "glass"`), `hideBalances`, and `favorites` to `localStorage`.
  - Clicking the Navbar `Demo`/`Spot` pill toggles `mode`; if on `/trade/[symbol]`, navigates to the matching scoped pair (`BTC_VUSD` ↔ `BTC_USDT`).
  - Navigating directly to `/trade/[symbol]` syncs `mode` from the URL suffix (`_VUSD` → `DEMO`, else `STANDARD`).
  - `useWallets()` and `useMarkets()` fetch all scopes once and filter client-side by `mode`. `useScopeValuation()` polls `GET /markets/:symbol` every 20s for the 8 scoped markets and flags `hasMissingOrStalePrices` if any held asset lacks a fresh quote.

### Flow 3: Deposits & Withdrawals (`STANDARD` Scope Only)
1. **Simulated Instant Deposit (`DepositDialog` → `POST /api/deposits`):**
   - Frontend generates a retry-stable UUID via `useIdempotencyKey()` and sends header `Idempotency-Key`.
   - Backend validates `STANDARD` active non-virtual `canDeposit` asset, decimal precision (`<= asset.precision`), and `>= minDeposit`.
   - Replays identical `(userId, idempotencyKey)` with `200`; mismatched payload throws `409`.
   - Inside `$transaction`: upserts & locks `STANDARD` wallet `FOR UPDATE`, creates `Deposit(status: COMPLETED)`, credits `available += amount`, writes `LedgerEntry(DEPOSIT)`.
2. **Two-Phase Withdrawal (`WithdrawDialog` → `POST /api/withdrawals`):**
   - Validates `STANDARD` active non-virtual `canWithdraw` asset (`403` for virtual/blocked), precision, `>= minWithdrawal`, `destinationAddress` (3–255 chars), and `Idempotency-Key` (checks asset + amount + destination match).
   - Inside `$transaction`: locks `STANDARD` wallet `FOR UPDATE`, verifies `available >= amount`, creates `Withdrawal(status: PENDING)`, moves `amount` from `available` to `locked`, writes `LedgerEntry(WITHDRAWAL_LOCK)`.
   - **Settlement (internal service only — no HTTP route yet):** `WithdrawalService.completeWithdrawal()` locks `withdrawal` then `wallet`, deducts `locked -= amount`, writes `WITHDRAWAL_COMPLETE`; `failWithdrawal(id, reason)` unlocks `locked -> available` and writes `WITHDRAWAL_RELEASE`.

### Flow 4: Order Placement → Matching Engine → Atomic Settlement → Cancel
1. **Order Entry (`OrderForm` → `POST /api/orders`):**
   - Resolves `targetScope` from `market.scope` and matches the scoped quote/base wallet.
   - **Important:** The frontend `"Market"` tab is a **client-side synthetic market order** that submits `type: "LIMIT"` with a ±0.2% slippage price (`ceil(bestAsk * 1.002)` for BUY, `floor(bestBid * 0.998)` for SELL) because backend currently only supports `OrderType.LIMIT`.
   - Sends `Idempotency-Key`.
2. **Validation & Lock (`OrderService.placeLimitOrder`):**
   - Checks `validateOrderAgainstMarket`: `TRADING` status (`MARKET_NOT_TRADING`), `tickSize` (`FILTER_FAILURE_PRICE`), `minQty`/`stepSize` (`FILTER_FAILURE_LOT_SIZE`), `minNotional` (`FILTER_FAILURE_NOTIONAL`).
   - Computes reservation (`computeRequiredLock`):
     - `BUY`: `ceil(price * quantity * (1 + takerFeeRate), quoteAsset.precision)` in quote asset.
     - `SELL`: `quantity` in base asset.
   - Enters `bookRegistry.runSerialized(market.id, ...)`.
   - `OrderRepository.placeLimitOrder`: locks scoped wallet `FOR UPDATE`, re-checks idempotency, creates `Order(status: OPEN, sequence: autoincrement)`, moves funds `available -> locked`, writes `ORDER_LOCK`.
3. **Pure TS Matching (`MatchingEngine.match` + `OrderBook`):**
   - Maintains sorted `PriceLevel[]` (bids DESC, asks ASC) with FIFO queues ordered by `sequence ASC`.
   - Crosses opposing levels while prices match (`buy >= bestAsk` or `sell <= bestBid`).
   - **Self-Trade Prevention (`EXPIRE_TAKER`):** If `incoming.userId === resting.userId`, immediately stops matching, leaves resting order intact, and marks `stpTriggered = true` (taker remainder does not rest).
   - Executes at **maker's resting price** (`fillPrice = resting.price`).
   - If zero fills and not STP: adds order to in-memory book, publishes `orderbook:changed`, returns `201`.
4. **Atomic Trade Settlement (`TradeRepository.settleMatchedOrder`):**
   - Single PostgreSQL `$transaction`: upserts fee user & required scoped wallets → locks sorted `orderIds` `FOR UPDATE` → locks sorted `walletIds` `FOR UPDATE`.
   - For each fill: computes maker/taker fees (`ROUND_DOWN` to 18 decimals), inserts `Trade`, updates 5 wallets (buyer quote/base, seller base/quote, exchange fee wallet), and queues 5–7 `LedgerEntry` rows sharing one `transactionId`.
   - Finalizes statuses (`FILLED`, `PARTIALLY_FILLED`, or `CANCELLED`/`REJECTED` on STP). Whenever an order reaches a terminal state with `remainingLockedAmount > 0` (e.g. BUY price improvement, maker fee savings, rounding dust, or STP), refunds leftover lock back to `available` (`ORDER_UNLOCK`).
   - If DB settlement throws, `OrderService` calls `tradeService.rehydrateMarketBook(market.id)` so in-memory book never diverges from Postgres.
   - Post-commit: emits `trade:executed` per fill and `orderbook:changed`.
5. **Cancellation (`DELETE /api/orders/:id`):**
   - Verifies ownership, enters `bookRegistry.runSerialized(marketId, ...)`, locks `orders` row `FOR UPDATE OF o` then wallet `FOR UPDATE`, verifies `OPEN`/`PARTIALLY_FILLED` (`409` otherwise), unlocks `remainingLockedAmount` (`ORDER_UNLOCK`), removes from in-memory book, and broadcasts `orderbook:changed`.

### Flow 5: Market Data Oracle, Candlestick Charts & Market Maker
- **Binance Vision Oracle (`BinanceOracleClient` + `TickerStore`):**
  - Connects without API keys to `wss://data-stream.binance.vision:443/stream` (`<sym>@bookTicker` + `<sym>@ticker`) and REST `https://data-api.binance.vision/api/v3/*`.
  - Drops out-of-order updates via `exchangeUpdateId`, computes `midPrice`/`spread`/`spreadBps` with `Prisma.Decimal`, marks quotes older than `15s` as `isStale: true`, throttles `ticker:updated` bus emissions to 500ms/symbol, and runs a 45s silence watchdog with exponential backoff + jitter reconnect.
  - `GET /api/markets/:symbol/klines` proxies Binance `/api/v3/klines` (`1m|5m|15m|1h|4h|1d`, limit `10..500`) with per-interval in-memory TTL cache (`10s`–`60s`). Returns `503` on upstream failure (never fabricates bars).
- **Frontend Chart (`ChartPanel` + `CandlestickChart` + `buildCandleSeries`):**
  - Loads 200 historical bars via REST (`refetchInterval: 30s`) and merges live WS `recentTrades` + fresh WS `ticker.midPrice` into the active OHLCV bar rendered with `lightweight-charts` v5.
- **Automated Market Maker (`MarketMakerWorker`):**
  - Active when `ENABLE_MARKET_MAKER="true"`; trades as `mm-bot@sikka.internal` across all 16 markets (`STANDARD` & `DEMO`) with 4 levels/side (`0.05%, 0.15%, 0.30%, 0.50%`), `3s` tick loop, `5 bps` mid-price tolerance, `30s` max quote age, cancel-first refresh, stale-oracle kill-switch, and `30%–70%` base inventory skew guard.

### Flow 6: Real-Time WebSocket Streaming & Fallback
- **Backend (`RealtimeWsServer` on `/ws`, 64 KiB max payload, unauthenticated public data only):**
  - Supports channels `orderbook:<SYMBOL>`, `trades:<SYMBOL>`, `ticker:<SYMBOL>`.
  - Client sends `{ op: "subscribe" | "unsubscribe", channel }` or `{ op: "ping" }`.
  - Server replies `{ op: "subscribed" | "unsubscribed" | "pong" | "error" }` and immediately pushes an initial depth-20 `snapshot` on `orderbook:*` and cached `ticker` on `ticker:*`.
  - `ticker:updated` from one `externalSymbol` (e.g. `BTCUSDT`) fans out to both `ticker:BTC_USDT` and `ticker:BTC_VUSD`.
  - Server runs a 30s ping/pong liveness reaper.
- **Frontend (`exchangeWsClient` + `useMarketStream` on `/trade/[symbol]` only):**
  - Reference-counts channel subscriptions; opens socket on first subscriber and disconnects cleanly when leaving `/trade/[symbol]` (count reaches 0).
  - Client sends `{ op: "ping" }` every 15s with a 5s pong watchdog; reconnects with exponential backoff + jitter and switches status to `"fallback"` after 2 failed attempts (triggering 3s REST snapshot polling).
  - `useMarketStreamStore` enforces monotonic `BigInt` sequence ordering: drops stale orderbook snapshots (`incoming < current`, allowing equal for cancels), and on trade sequence gaps (`incoming > lastTradeSequence + 1n`) immediately triggers a full REST snapshot resync.
  - **Private User Data (Orders, Balances, Trades):** No private WS channels exist; refreshed via 10s REST polling (`UserOrdersPanel`, `DashboardPage`) and React Query cache updates/invalidations after mutations.

---

## 5. Complete Backend HTTP & WebSocket API Reference

### Global Middleware & Conventions
- CORS allowlist from `CORS_ORIGIN` (`credentials: true`), allowed headers: `Content-Type`, `Authorization`, `Idempotency-Key`.
- Success envelope: `{ success: true, message?, data: ... }`.
- Error envelope: `{ success: false, code?, message, errors? }`.
- Structured HTTP `code` values: `RATE_LIMIT_EXCEEDED`, `MARKET_NOT_TRADING`, `FILTER_FAILURE_PRICE`, `FILTER_FAILURE_LOT_SIZE`, `FILTER_FAILURE_NOTIONAL`.

### HTTP Endpoints
| Group | Method & Path | Guards / Limits | Key Request Details | Key Response / Notes |
|---|---|---|---|---|
| **Health** | `GET /` | Public | — | Plain text `"Sikka Exchange API is running"` |
| | `GET /health` | Public | — | `200`/`503` Postgres `SELECT 1` probe |
| | `GET /health/market-data` | Public | — | `MarketDataHealth` (WS status, fresh/stale counts) |
| | `GET /health/email` | Public | `?verify=true` (optional live SMTP check) | `EmailHealthStatus` (+ `smtpVerify` if requested) |
| **Auth** | `POST /api/auth/register` | 10/15m/IP | `{ email, password (8..100), username? }` | `201 { user }` (`PENDING_VERIFICATION`) |
| | `POST /api/auth/verify-email` | 20/15m/IP | `{ token (16..256) }` | `200 { user }` (`ACTIVE` + `$100k VUSD` grant) |
| | `POST /api/auth/resend-verification` | 5/15m/IP | `{ email }` | `200` uniform anti-enumeration response |
| | `POST /api/auth/login` | 5/15m/IP | `{ email, password }` | `200 { user, accessToken }` + sets `refresh_token` cookie |
| | `POST /api/auth/refresh` | 30/15m/IP | Cookie `refresh_token` | `200 { user, accessToken }` + rotates cookie |
| | `POST /api/auth/logout` | Public | Cookie `refresh_token` | `200` idempotent revoke + clears cookie |
| | `GET /api/auth/email-health` | Public | — | Non-secret SMTP config status |
| | `GET /api/auth/me` | `authenticate` | `Bearer <jwt>` | `200 { user }` (`ACTIVE` & `SUSPENDED`) |
| **Wallets** | `GET /api/wallets` | `authenticate` | `?scope=STANDARD\|DEMO` | `200 { wallets[] }` |
| | `GET /api/wallets/demo-grant` | `authenticate` | — | `200 { grant \| null }` |
| | `GET /api/wallets/:assetSymbol` | `authenticate` | `?scope=STANDARD\|DEMO` | `200 { wallet }` (lazy-creates 0-bal wallet) |
| **Deposits** | `POST /api/deposits` | `authenticate`, 120/60s, `ACTIVE` | `Idempotency-Key`, `{ assetSymbol, amount }` | `201`/`200 { deposit, wallet }` (`STANDARD` only, instant `COMPLETED`) |
| | `GET /api/deposits` | `authenticate` | — | `200 { deposits[] }` |
| | `GET /api/deposits/:id` | `authenticate` | UUID param | `200 { deposit }` |
| **Withdrawals** | `POST /api/withdrawals` | `authenticate`, 120/60s, `ACTIVE` | `Idempotency-Key`, `{ assetSymbol, amount, destinationAddress }` | `201`/`200 { withdrawal, wallet }` (`STANDARD` only, `PENDING` locked) |
| | `GET /api/withdrawals` | `authenticate` | — | `200 { withdrawals[] }` |
| | `GET /api/withdrawals/:id` | `authenticate` | UUID param | `200 { withdrawal }` |
| **Markets** | `GET /api/markets` | Public | — | `200 { markets[] }` (16 seeded pairs) |
| | `GET /api/markets/health` | Public | — | `200 MarketDataHealth` |
| | `GET /api/markets/:symbol` | Public | `BTC_USDT` / `BTC_VUSD` | `200 { market, ticker \| null }` |
| | `GET /api/markets/:symbol/ticker` | Public | — | `200 { ticker }` or `503` if oracle cold |
| | `GET /api/markets/:symbol/klines` | Public | `?interval=1m\|5m\|15m\|1h\|4h\|1d&limit=10..500` | `200 { candles[] }` or `503` |
| | `GET /api/markets/:symbol/orderbook` | Public | `?depth=1..100` (default 20) | `200 { symbol, bids, asks, lastSequence }` |
| | `GET /api/markets/:symbol/trades` | Public | `?limit=1..200` (default 50) | `200 { trades[] }` (public tape, no userIds/fees) |
| **Orders** | `POST /api/orders` | `authenticate`, 120/60s, `ACTIVE` | `Idempotency-Key`, `{ marketSymbol, side, type?: "LIMIT", price, quantity }` | `201`/`200 { order, wallet }` |
| | `DELETE /api/orders/:id` | `authenticate`, 120/60s, `ACTIVE` | UUID param | `200 { order, wallet }` or `409` if non-cancellable |
| | `GET /api/orders` | `authenticate` | `?marketSymbol=&status=` | `200 { orders[] }` |
| | `GET /api/orders/:id` | `authenticate` | UUID param | `200 { order }` |
| **Trades** | `GET /api/trades` | `authenticate` | `?limit=1..200` (default 50) | `200 { trades[] }` (authenticated user's fills with role & own fee) |

### WebSocket Protocol (`/ws`)
- **Client → Server:** `{ "op": "subscribe" | "unsubscribe", "channel": "orderbook|trades|ticker:<SYMBOL>" }` or `{ "op": "ping" }`.
- **Server → Client Control:** `{ "op": "pong" | "subscribed" | "unsubscribed" }` or `{ "op": "error", "code": "INVALID_JSON|INVALID_MESSAGE|UNSUPPORTED_OP|INVALID_CHANNEL|UNKNOWN_MARKET", "message": "..." }`.
- **Server → Client Push:**
  - `{ "channel": "orderbook:<SYM>", "type": "snapshot", "sequence": "...", "data": OrderBookDTO }`
  - `{ "channel": "trades:<SYM>", "type": "trade", "sequence": "...", "data": PublicTradeDTO }`
  - `{ "channel": "ticker:<SYM>", "type": "ticker", "data": TickerDTO }`

---

## 6. Frontend App Router Sitemap & Architecture

| Route | File | Guard | Primary Components & Data Sources |
|---|---|---|---|
| `/` | `frontend/src/app/(marketing)/page.tsx` | Public | `<Navbar>`, hero CTAs (`/register`, `/trade/BTC_VUSD`), `<LiveTickerStrip>` (5s REST poll of DEMO pairs) |
| `/login` | `frontend/src/app/(auth)/login/page.tsx` | Public | `<AuthSplitShell>` + `SikkaSculpture3D(vault)` + `<LoginForm>` (honors safe `?next=`) |
| `/register` | `frontend/src/app/(auth)/register/page.tsx` | Public | `<AuthSplitShell>` + `<RegisterForm>` (4-bar password strength, `/auth/email-health` warning, resend CTA) |
| `/verify-email` | `frontend/src/app/(auth)/verify-email/page.tsx` | Public | `<AuthSplitShell>` + `<VerifyEmailCard>` (auto-submits `?token=`, manual paste, resend) |
| `/dashboard` | `frontend/src/app/(exchange)/dashboard/page.tsx` | `<AuthGuard>` (client redirect to `/login?next=...`) | Scoped portfolio valuation hero, `SikkaSculpture3D(coin)`, Markets Watchlist (All/Favorites/Gainers + 7d sparklines), Open Orders (quick cancel) & Recent Trades |
| `/trade/[symbol]` | `frontend/src/app/(exchange)/trade/[symbol]/page.tsx` | Public view; trading requires auth | `generateStaticParams` for 16 symbols → `<TerminalWorkspace>` (`<MarketHeaderBar>`, `<ChartPanel>`, `<OrderBookPanel>` + `<RecentTradesPanel>`, `<OrderForm>`, `<UserOrdersPanel>`, mobile bottom sheet) |
| `/wallets` | `frontend/src/app/(exchange)/wallets/page.tsx` | `<AuthGuard>` | Scoped Total/Available/Locked summary, Asset Allocation bar, `<WalletTable>`, `STANDARD`-only `<DepositDialog>` & `<WithdrawDialog>` + Deposits/Withdrawals tabs |

### Key Frontend Details
- **No `middleware.ts`:** All route protection is client-side via `<AuthGuard>` (`src/features/auth/auth-guard.tsx`).
- **Providers (`src/components/providers.tsx`):** `ThemeProvider` (`next-themes`, class `.dark`) → `QueryClientProvider` (`staleTime: 10s`, `retry: 1`, `refetchOnWindowFocus: false`) → `TooltipProvider` → `<AuthBootstrap />` → `<UiStyleSync />` → `<Toaster />` (`sonner`).
- **Styling (`src/app/globals.css`):** Tailwind v4 dark/light tokens + 3 dark surface styles (`data-ui-style="obsidian|stealth|glass"` toggled in XL Navbar).
- **Next.js 16 Note (`frontend/AGENTS.md`):** Uses Next.js `16.4.6` with `cacheComponents: true` and `partialPrefetching: true`; always check `frontend/node_modules/next/dist/docs/` before modifying Next.js config or routing primitives.

---

## 7. Shipped Upgrades & Remaining Roadmap Notes

### Newly Shipped Across Phases 1–4
1. **Core Bug Fixes & Hygiene (Phase 1.1):**
   - `MarketMakerWorker` now embeds a per-boot nonce `bootId` (`mm:${symbol}:${bootId}:${cycleId}:${side}:${level}`) eliminating post-restart `409` collisions.
   - PostgreSQL migration `20261217090000_add_deposits_positive_amount_check` enforces `CHECK (amount > 0)` on `deposits`.
   - `auth.controller.ts` delegates `AppError` formatting to the global `app.ts` handler (preserving `code`); `trade.repository.ts` rounds maker/taker fees to `quoteAsset.precision`; `GET /api/trades` supports `?scope=DEMO|STANDARD` and `?marketSymbol=`.
   - Frontend clears `QueryClient` cache on logout, session expiry, and login; `CandlestickChart` preserves pan/zoom via incremental `series.update()` on live ticks; Order Book / Tape clicks rotate `OrderForm`'s idempotency key; `Navbar` no longer polls market tickers when logged out.
2. **Instant `$100,000 VUSD` Guest Sandbox → `0.00` `STANDARD` Flow (Phase 1.2):**
   - `useGuestSandboxStore` (`frontend/src/stores/guest-sandbox-store.ts`) enables zero-login dummy trading on `/trade/*_VUSD` against live `/ws` prices with zero PostgreSQL bloat.
   - Connecting an account wipes `useGuestSandboxStore` + `QueryClient`, defaults `useAccountModeStore.mode = "STANDARD"`, routes to `/trade/BTC_USDT`, and surfaces an inline **`Balance: 0.00 USDT → Deposit Funds`** action inside `OrderForm`.
3. **Minimal Dark UI & Guided Pulse Tour (Phase 2):**
   - Unified `#0B0E11` / `#131720` slate dark design system (unused `aceternity/*` and `ui/*` files removed), zero-paragraph micro-UI across `/`, `/trade/[symbol]`, `/dashboard`, and `/wallets`, and event-driven pulsing beacons + coachmark popups (`useOnboardingStore` + `PulseDot` + `GuidedCoachPopup`).
4. **Read-Only Gemini AI Copilot (Phase 3):**
   - `backend/src/modules/ai/` (`@google/genai` `gemini-2.5-flash` + deterministic fallback) with pure TS `EMA(9/21)`, `RSI(14)`, `ATR(14)` (`ai.indicators.ts`), 4 read-only tools (`ai.tools.ts`), strict trade-execution refusal, and the terminal `AI Guide` tab (`frontend/src/features/ai/ai-guide-panel.tsx`).
5. **DevOps, Observability & Vercel Stack (Phase 4):**
   - Redis 7 (`backend/src/infra/redis.ts`): `rate-limit-redis`, `/klines` & AI FAQ caching, and `RealtimeEventBus` Pub/Sub multi-replica bridge.
   - Structured Pino JSON logging (`backend/src/infra/logger.ts`), 6 custom Prometheus metrics at `GET /metrics` (`backend/src/infra/metrics.ts`), and 5-minute `LedgerAuditorWorker` (`sikka_ledger_drift_wallets`).
   - Nginx reverse proxy (`infra/nginx/nginx.conf`), Prometheus + pre-provisioned Grafana dashboard (`infra/grafana/dashboards/sikka.json`), hardened non-root Dockerfiles, `infra/scripts/backup-db.sh`, root `Makefile`, `frontend/vercel.json` + configurable `COOKIE_SAME_SITE`, and Trivy + GHCR CI (`.github/workflows/ci.yml`).

### Remaining Future Enhancements (Non-Blocking)
- `WithdrawalService.completeWithdrawal` / `failWithdrawal` remain internal service methods (no admin approval HTTP endpoint yet).
- Matching engine `OrderBook` remains serialized per process (`RealtimeEventBus` fans out across replicas via Redis Pub/Sub; horizontal matching sharding by `marketId` is a future step).

---

## 8. Environment Variables, Commands & Test Inventory

### Required Environment Variables (Names Only — Never Commit Real Secrets)
- **Backend (`backend/.env` — see `backend/.env.example`):**
  - Core: `PORT` (`8080`), `NODE_ENV`, `DATABASE_URL`, `TEST_DATABASE_URL`, `REDIS_URL`, `CORS_ORIGIN`, `APP_BASE_URL`, `COOKIE_SAME_SITE` (`strict` locally, `none` for cross-origin Vercel)
  - JWT: `JWT_ACCESS_SECRET` (32+ chars), `JWT_ISSUER` (`sikka-exchange`), `JWT_AUDIENCE` (`sikka-api`)
  - Email (Nodemailer SMTP): `EMAIL_MODE` (`live | ethereal | test | disabled`), `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`, `SMTP_PASS`, `EMAIL_FROM`
  - Bot & AI & Metrics: `ENABLE_MARKET_MAKER` (`true | false`), `GEMINI_API_KEY`, `GEMINI_MODEL` (`gemini-2.5-flash`), `METRICS_BEARER_TOKEN`
- **Frontend (`frontend/.env.local` / Vercel Project Settings):**
  - `NEXT_PUBLIC_API_URL` (`http://localhost:8080/api` or `https://api.yourdomain.com/api`)
  - `NEXT_PUBLIC_WS_URL` (`ws://localhost:8080/ws` or `wss://api.yourdomain.com/ws`)

### Common Developer & Ops Commands
```bash
# Root Makefile shortcuts
make up                      # Postgres + Redis + Backend + Frontend + Nginx (:80)
make up-obs                  # Full stack + Prometheus (:9090) + Grafana (:3001)
make test                    # Full backend + frontend typecheck, lint, unit, integration, build
make reconcile               # Run REPEATABLE READ append-only ledger drift audit
make backup                  # Gzipped pg_dump to ./backups/
```

### Complete Test Suite Map (47 Test Files Total)
- **Backend Unit Tests (`34` files, `173` tests in `backend/src/**/__tests__/*.test.ts`)**
- **Backend Integration Tests (`8` files, `20` tests in `backend/tests/integration/*.test.ts`)**
- **Frontend Tests (`5` files, `13` tests in `frontend/src/**/__tests__/*.test.{ts,tsx}`)**

---

## 9. Guardrails for Future AI Agents Modifying This Repo

1. **Never bypass `BookRegistry.runSerialized` or mutate `wallets` without paired `ledger_entries`.** Every balance change must happen atomically inside a PostgreSQL transaction with an immutable ledger row and pass `WalletReconciliationService.findMismatchedWallets() === []`.
2. **Preserve canonical PostgreSQL lock order:** Always lock `orders` (sorted by ID) before `wallets` (sorted by ID), and `withdrawals` before `wallets`.
3. **Never mix `WalletScope.DEMO` and `WalletScope.STANDARD`:** `VUSD` and `*_VUSD` balances must stay permanently isolated from deposits, withdrawals, and `*_USDT` settlement.
4. **Never use IEEE-754 JS floats for balances, locks, prices, quantities, or fees:** Use `Prisma.Decimal` / `decimal.js` everywhere and serialize as strings.
5. **Keep `backend/src/modules/matching/` pure TypeScript:** Do not import Prisma or Express inside `matching/`.
6. **Broadcast WebSocket events strictly post-commit:** Never emit `orderbook:changed` or `trade:executed` inside an uncommitted DB transaction; if settlement fails, rehydrate the market book from Postgres.
7. **Always run typecheck + tests after edits:** `backend` (`npx tsc --noEmit && npm test && npm run test:integration`) and `frontend` (`npx next typegen && npx tsc --noEmit && npm run lint && npm test`).

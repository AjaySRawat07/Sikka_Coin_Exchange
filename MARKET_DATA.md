# Sikka Exchange — Market Data & Multi-Currency Integration

## External Provider Integration
- **Provider:** Binance Vision public market data API (`wss://data-stream.binance.vision:443/stream` WebSockets & `https://data-api.binance.vision` REST). Zero API key required.
- **Role in Architecture:** External market data provides live reference quotes, 24h statistics, and historical OHLCV candlesticks, and drives the automated market-maker ladder. It never dictates user balances or internal matching history.

## Supported Assets & Verified Pairs
Empirically verified live against `data-api.binance.vision` (`/api/v3/ticker/24hr` & `/api/v3/klines`):
- **Assets (11):** `INR`, `USDT`, `VUSD` (virtual demo), `BTC`, `ETH`, `SOL`, `BNB`, `XRP`, `ADA`, `DOGE`, `LTC`.
- **Markets (16):** `BTC_VUSD`, `ETH_VUSD`, `SOL_VUSD`, `BNB_VUSD`, `XRP_VUSD`, `ADA_VUSD`, `DOGE_VUSD`, `LTC_VUSD` (`WalletScope.DEMO`) and `BTC_USDT`, `ETH_USDT`, `SOL_USDT`, `BNB_USDT`, `XRP_USDT`, `ADA_USDT`, `DOGE_USDT`, `LTC_USDT` (`WalletScope.STANDARD`).

## Feed Normalization, Freshness & Resilience
1. **Dynamic Discovery:** `binanceOracle.loadConfiguredSymbols()` loads unique non-null `externalSymbol` values from active/non-halted Postgres `Market` rows at boot before starting the WS stream and REST warm-up (`bookTicker` + `24hr`).
2. **Real-Time Streams:** Subscribes to both `<sym>@bookTicker` (bid/ask/mid/spread) and `<sym>@ticker` (24h price change %, high, low, volume) across all symbols on a single multiplexed WS connection with exponential backoff + jitter reconnect and a 45s silence watchdog.
3. **Staleness & Valuation Safety:** Quotes older than `15,000ms` mark `isStale: true`. `MarketMakerWorker` pulls open quotes when stale (`kill-switch`), and frontend portfolio valuation refuses to render misleading USD totals when held asset prices are missing or stale.
4. **Historical Candlesticks (`GET /api/markets/:symbol/klines`):** Proxies Binance `/api/v3/klines` (`1m`, `5m`, `15m`, `1h`, `4h`, `1d`) with short-TTL per-interval caching (`10s`–`60s`). Returns `503 ServiceUnavailableError` when Binance is unreachable rather than fabricating synthetic candles.
5. **Health Observability:** Exposed via `GET /api/markets/health` and `GET /health/market-data` (`wsConnected`, `subscribedSymbols`, `freshCount`, `staleCount`, `lastWsMessageAt`, `lastRestSyncAt`, `lastError`).

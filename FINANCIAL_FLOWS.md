# Sikka Exchange — Financial Flows & Accounting Invariants

## Double-Entry & Zero-Drift Invariants
Every balance state change (`available` / `locked`) in `wallets` is paired atomically within the same PostgreSQL transaction with an immutable `ledger_entries` row recording `availableDelta`, `lockedDelta`, `availableAfter`, `lockedAfter`, `referenceType`, `referenceId`, and a unique `idempotencyKey`.

`WalletReconciliationService` (`REPEATABLE READ`) verifies:
- `wallet.available == SUM(ledger_entries.available_delta)`
- `wallet.locked == SUM(ledger_entries.locked_delta)`
- Database `CHECK` constraints forbid negative `available`, negative `locked`, invalid prices/quantities/fees, self-trades, and virtual asset deposit/withdrawal flags.

## Account Scope Separation (`WalletScope.DEMO` vs `WalletScope.STANDARD`)
- **`VUSD` (Virtual USD - Demo):** Seeded with `isVirtual = true`, `canDeposit = false`, `canWithdraw = false`. Exists strictly inside `WalletScope.DEMO`. Never treated as real USD or `USDT`.
- **Standard Simulated Spot Assets (`INR`, `USDT`, `BTC`, `ETH`, `SOL`, `BNB`, `XRP`, `ADA`, `DOGE`, `LTC`):** Deposits (`POST /api/deposits`) and withdrawals (`POST /api/withdrawals`) operate strictly against `WalletScope.STANDARD`. Attempting to deposit/withdraw `VUSD` returns `400` / `403`, and attempting to withdraw `DEMO` crypto holdings fails because `DEMO` wallets are invisible to withdrawal locks.

## $100,000 Demo Joining Bonus (`DemoGrantService`)
- **Grant Policy:** Credited atomically once inside the `authService.verifyEmail` PostgreSQL transaction when an eligible `PENDING_VERIFICATION` user transitions to `ACTIVE`.
- **Duplicate Protection:** Enforced at DB level via `DemoGrant` (`userId @unique`, `idempotencyKey @unique`) and atomic `INSERT INTO "demo_grants" ... ON CONFLICT DO NOTHING RETURNING "id"`. Only the winning transaction creates the `+100000.00 VUSD` wallet credit and `WELCOME_BONUS` ledger entry.

## Order Lock, Matching Settlement & Price-Improvement Refund
1. **Place Limit Order:**
   - `BUY`: locks `price * quantity * (1 + takerFeeRate)` in quote asset (`VUSD` for `*_VUSD`, `USDT` for `*_USDT`).
   - `SELL`: locks `quantity` in base asset within the matching `WalletScope`.
2. **Cancel Order:** Locks order first (`FOR UPDATE`), then locked wallet in the market's `WalletScope`, releases `remainingLockedAmount`, writes `ORDER_UNLOCK`, and ensures 5 concurrent `DELETE` requests yield 1 `200` and 4 `409` responses.
3. **Trade Settlement:** Locks sorted `orderIds` then sorted `walletIds` (`FOR UPDATE`), executes at maker price, credits exchange fee account (`fees@sikka.internal`) in the same `WalletScope`, and when a `BUY` order completes (`FILLED`) at a lower price/maker fee, refunds leftover `remainingLockedAmount` back to `available` (`ORDER_UNLOCK`).

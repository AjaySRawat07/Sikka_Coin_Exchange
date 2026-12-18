import crypto from "node:crypto";
import { MarketStatus, OrderSide, OrderStatus, Prisma, WalletScope } from "@prisma/client";
import prisma from "../../config/prisma.js";
import { binanceOracle } from "../market-data/binance-oracle.client.js";
import type { PriceOracle } from "../market-data/price-oracle.interface.js";
import { orderRepository } from "../order/order.repository.js";
import { orderService } from "../order/order.service.js";
import { walletService } from "../wallet/wallet.service.js";
import { ConflictError, NotFoundError } from "../../utils/errors.js";
import { loadMarketMakerConfig } from "./market-maker.config.js";
import { calculateLadderQuotes } from "./quote-calculator.js";
import type {
  BotAssetBalances,
  BotStatus,
  MarketMakerConfig,
  MarketMakerMarketConfig,
  MarketQuoteCursor,
} from "./market-maker.types.js";

const ACTIVE_ORDER_STATUSES: OrderStatus[] = [
  OrderStatus.OPEN,
  OrderStatus.PARTIALLY_FILLED,
];

export interface MarketMakerWorkerOptions {
  config?: MarketMakerConfig;
  oracle?: PriceOracle;
  resolveBotUserId?: () => Promise<string | null>;
  nowFn?: () => number;
  bootId?: string;
}

export class MarketMakerWorker {
  private readonly config: MarketMakerConfig;
  private readonly oracle: PriceOracle;
  private readonly resolveBotUserIdFn: () => Promise<string | null>;
  private readonly nowFn: () => number;
  private readonly bootId: string;

  private botUserId: string | null = null;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private inFlightTick: Promise<void> | null = null;
  private running = false;
  private isShuttingDown = false;
  private cyclesCompleted = 0;
  private cycleCounter = 0;
  private lastError: string | null = null;
  private readonly cursors = new Map<string, MarketQuoteCursor>();

  constructor(options: MarketMakerWorkerOptions = {}) {
    this.config = options.config ?? loadMarketMakerConfig();
    this.oracle = options.oracle ?? binanceOracle;
    this.nowFn = options.nowFn ?? (() => Date.now());
    this.bootId = options.bootId ?? crypto.randomUUID().slice(0, 8);
    this.resolveBotUserIdFn =
      options.resolveBotUserId ??
      (async () => {
        const user = await prisma.user.findUnique({
          where: { email: this.config.botEmail },
          select: { id: true },
        });
        return user?.id ?? null;
      });
  }

  getStatus(): BotStatus {
    return {
      enabled: this.config.enabled,
      running: this.running,
      isShuttingDown: this.isShuttingDown,
      cyclesCompleted: this.cyclesCompleted,
      lastError: this.lastError,
    };
  }

  async start(): Promise<void> {
    if (!this.config.enabled || this.running) {
      return;
    }

    this.isShuttingDown = false;
    this.running = true;

    // Clean up any orphaned resting quotes left behind by an earlier ungraceful crash
    await this.cancelAllOpenQuotes();
    this.scheduleNextTick(0);
  }

  async stop(): Promise<void> {
    this.isShuttingDown = true;
    this.running = false;

    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = null;
    }

    if (this.inFlightTick) {
      await this.inFlightTick;
    }

    await this.cancelAllOpenQuotes();
  }

  async runCycle(marketSymbol: string): Promise<void> {
    const marketCfg = this.config.markets.find((m) => m.marketSymbol === marketSymbol);
    if (!marketCfg) {
      return;
    }

    const userId = await this.ensureBotUserId();
    if (!userId) {
      return;
    }

    const market = await orderRepository.findMarketBySymbol(marketCfg.marketSymbol);
    if (!market) {
      return;
    }

    const ticker = this.oracle.getTicker(marketCfg.externalSymbol);

    // 1. Kill-switch: pull all quotes if ticker is missing/stale or market halted
    if (!ticker || ticker.isStale || market.status !== MarketStatus.TRADING) {
      await this.cancelMarketOrders(userId, market.symbol);
      this.cursors.delete(market.symbol);
      return;
    }

    const openOrders = await orderService.getUserOrders(userId, {
      marketSymbol: market.symbol,
      statuses: ACTIVE_ORDER_STATUSES,
    });

    // 2. Tolerance check: avoid churning quotes when midPrice barely moved and orders are fresh
    const now = this.nowFn();
    const cursor = this.cursors.get(market.symbol);
    if (cursor && openOrders.length > 0 && now - cursor.quotedAtMs < marketCfg.maxOrderAgeMs) {
      const priceMovePct = ticker.midPrice
        .minus(cursor.lastQuotedMid)
        .abs()
        .div(cursor.lastQuotedMid);
      if (priceMovePct.lt(marketCfg.refreshTolerancePct)) {
        return;
      }
    }

    // 3. Cancel-first cycle: tolerate races where a trader filled/cleared an order milliseconds ago
    await this.cancelOrdersSafely(userId, openOrders.map((o) => o.id));

    // 4. Read updated available/total balances through WalletService and compute fresh ladder
    const marketScope = market.scope ?? WalletScope.STANDARD;
    const wallets = await walletService.getUserWallets(userId);
    const balances = this.extractBalances(
      wallets,
      market.baseAssetId,
      market.quoteAssetId,
      marketScope,
    );
    const plan = calculateLadderQuotes(ticker.midPrice, market, balances, marketCfg);

    const cycleId = ++this.cycleCounter;
    const allIntents = [...plan.bids, ...plan.asks];

    for (const intent of allIntents) {
      if (this.isShuttingDown) {
        break;
      }

      try {
        await orderService.placeLimitOrder({
          userId,
          marketSymbol: market.symbol,
          side: intent.side,
          price: intent.price.toFixed(),
          quantity: intent.quantity.toFixed(),
          idempotencyKey: `mm:${market.symbol}:${this.bootId}:${cycleId}:${intent.side}:${intent.levelIndex}`,
        });
      } catch (error) {
        // Skip individual level failures (e.g. balance changed mid-cycle) without killing the loop
        console.warn(
          `[MarketMaker] Failed placing ${intent.side} level ${intent.levelIndex} on ${market.symbol}:`,
          error instanceof Error ? error.message : error,
        );
      }
    }

    if (allIntents.length > 0) {
      this.cursors.set(market.symbol, {
        lastQuotedMid: ticker.midPrice,
        quotedAtMs: now,
      });
    } else {
      this.cursors.delete(market.symbol);
    }
  }

  private scheduleNextTick(delayMs: number): void {
    if (!this.running || this.isShuttingDown) {
      return;
    }

    this.timer = setTimeout(() => {
      this.timer = null;
      this.inFlightTick = this.executeTick().finally(() => {
        this.inFlightTick = null;
        if (this.running && !this.isShuttingDown) {
          this.scheduleNextTick(this.config.refreshIntervalMs);
        }
      });
    }, delayMs);
    this.timer.unref();
  }

  private async executeTick(): Promise<void> {
    try {
      for (const marketCfg of this.config.markets) {
        if (this.isShuttingDown) {
          break;
        }
        await this.runCycle(marketCfg.marketSymbol);
      }
      this.cyclesCompleted += 1;
      this.lastError = null;
    } catch (error) {
      this.lastError = error instanceof Error ? error.message : String(error);
      console.warn("[MarketMaker] Tick failed:", this.lastError);
    }
  }

  private async ensureBotUserId(): Promise<string | null> {
    if (this.botUserId) {
      return this.botUserId;
    }

    const resolved = await this.resolveBotUserIdFn();
    if (!resolved) {
      console.warn(`[MarketMaker] Bot account '${this.config.botEmail}' not found; run db:seed`);
      return null;
    }
    this.botUserId = resolved;
    return resolved;
  }

  private async cancelAllOpenQuotes(): Promise<void> {
    const userId = await this.ensureBotUserId();
    if (!userId) {
      return;
    }

    for (const marketCfg of this.config.markets) {
      await this.cancelMarketOrders(userId, marketCfg.marketSymbol);
      this.cursors.delete(marketCfg.marketSymbol);
    }
  }

  private async cancelMarketOrders(userId: string, marketSymbol: string): Promise<void> {
    const openOrders = await orderService.getUserOrders(userId, {
      marketSymbol,
      statuses: ACTIVE_ORDER_STATUSES,
    });
    await this.cancelOrdersSafely(
      userId,
      openOrders.map((o) => o.id),
    );
  }

  private async cancelOrdersSafely(userId: string, orderIds: string[]): Promise<void> {
    for (const orderId of orderIds) {
      try {
        await orderService.cancelOrder(userId, orderId);
      } catch (error) {
        // Order may have just been filled or cancelled concurrently—safe to ignore
        if (error instanceof ConflictError || error instanceof NotFoundError) {
          continue;
        }
        throw error;
      }
    }
  }

  private extractBalances(
    wallets: Array<{
      assetId: string;
      scope?: WalletScope;
      available: Prisma.Decimal;
      total: Prisma.Decimal;
    }>,
    baseAssetId: string,
    quoteAssetId: string,
    scope: WalletScope,
  ): BotAssetBalances {
    const matchesScope = (walletScope?: WalletScope) =>
      (walletScope ?? WalletScope.STANDARD) === scope;
    const base = wallets.find((w) => w.assetId === baseAssetId && matchesScope(w.scope));
    const quote = wallets.find((w) => w.assetId === quoteAssetId && matchesScope(w.scope));

    return {
      baseAvailable: base?.available ?? new Prisma.Decimal(0),
      baseTotal: base?.total ?? new Prisma.Decimal(0),
      quoteAvailable: quote?.available ?? new Prisma.Decimal(0),
      quoteTotal: quote?.total ?? new Prisma.Decimal(0),
    };
  }
}

export const marketMakerWorker = new MarketMakerWorker();

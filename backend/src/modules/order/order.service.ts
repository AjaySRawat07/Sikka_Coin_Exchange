import { OrderSide, Prisma, WalletScope } from "@prisma/client";
import { Decimal } from "decimal.js";
import { orderRepository } from "./order.repository.js";
import { computeRequiredLock } from "./order-lock.utils.js";
import { validateOrderAgainstMarket } from "../market/market.validator.js";
import { bookRegistry } from "../matching/book-registry.js";
import { matchingEngine } from "../matching/matching-engine.js";
import { tradeRepository } from "../trade/trade.repository.js";
import { serializePublicTrade } from "../trade/trade.serializer.js";
import { tradeService } from "../trade/trade.service.js";
import { eventBus } from "../realtime/event-bus.js";
import { withWalletTotal } from "../wallet/wallet.utils.js";
import { BadRequestError, ConflictError, NotFoundError } from "../../utils/errors.js";
import type {
  CancelOrderResult,
  CreateOrderInput,
  CreateOrderResult,
  ListOrdersFilter,
  OrderMarketConfig,
  OrderRecord,
} from "./order.types.js";

export { computeRequiredLock };

function isUniqueConstraintError(error: unknown): boolean {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002";
}

export class OrderService {
  private assertReplayMatches(
    existing: OrderRecord,
    market: OrderMarketConfig,
    side: OrderSide,
    price: Prisma.Decimal,
    quantity: Prisma.Decimal,
  ): void {
    if (
      existing.marketId !== market.id ||
      existing.side !== side ||
      !existing.price.equals(price) ||
      !existing.quantity.equals(quantity)
    ) {
      throw new ConflictError("Idempotency key has already been used with a different payload");
    }
  }

  private async resolveIdempotentReplay(
    existing: OrderRecord,
    market: OrderMarketConfig,
    side: OrderSide,
    price: Prisma.Decimal,
    quantity: Prisma.Decimal,
    userId: string,
  ): Promise<CreateOrderResult> {
    this.assertReplayMatches(existing, market, side, price, quantity);

    const wallet = await orderRepository.findWalletByUserAndAsset(
      userId,
      existing.lockedAssetId,
      market.scope ?? WalletScope.STANDARD,
    );
    if (!wallet) {
      throw new Error(`Wallet missing for existing order ${existing.id}`);
    }

    return {
      order: existing,
      wallet: withWalletTotal(wallet),
      idempotentReplay: true,
    };
  }

  async placeLimitOrder(input: CreateOrderInput): Promise<CreateOrderResult> {
    const marketSymbol = input.marketSymbol.trim().toUpperCase();
    const idempotencyKey = input.idempotencyKey.trim();

    let price: Prisma.Decimal;
    let quantity: Prisma.Decimal;
    try {
      price = new Prisma.Decimal(input.price);
      quantity = new Prisma.Decimal(input.quantity);
    } catch {
      throw new BadRequestError("Order price and quantity must be valid decimal strings");
    }

    if (!price.isFinite() || price.lte(0) || !quantity.isFinite() || quantity.lte(0)) {
      throw new BadRequestError("Order price and quantity must be greater than zero");
    }

    const market = await orderRepository.findMarketBySymbol(marketSymbol);
    if (!market) {
      throw new NotFoundError(`Market '${marketSymbol}' was not found`);
    }

    const existing = await orderRepository.findByUserAndIdempotencyKey(
      input.userId,
      idempotencyKey,
    );
    if (existing) {
      return this.resolveIdempotentReplay(existing, market, input.side, price, quantity, input.userId);
    }

    const validation = validateOrderAgainstMarket(market, { price, quantity });
    if (!validation.valid) {
      throw new BadRequestError(validation.message, validation.code);
    }

    const { lockedAssetId, lockedAssetSymbol, requiredLock } = computeRequiredLock(
      market,
      input.side,
      price,
      quantity,
    );

    try {
      return await bookRegistry.runSerialized(market.id, async (book) => {
        const { order, wallet, alreadyExisted } = await orderRepository.placeLimitOrder({
          userId: input.userId,
          marketId: market.id,
          marketSymbol: market.symbol,
          walletScope: market.scope ?? WalletScope.STANDARD,
          side: input.side,
          price,
          quantity,
          lockedAssetId,
          lockedAssetSymbol,
          requiredLock,
          idempotencyKey,
        });

        if (alreadyExisted) {
          this.assertReplayMatches(order, market, input.side, price, quantity);
          return {
            order,
            wallet: withWalletTotal(wallet),
            idempotentReplay: true,
          };
        }

        const qtyDecimal = new Decimal(order.quantity.toFixed());
        const matchResult = matchingEngine.match(book, {
          id: order.id,
          userId: order.userId,
          marketId: order.marketId,
          side: order.side,
          price: new Decimal(order.price.toFixed()),
          quantity: qtyDecimal,
          remainingQty: qtyDecimal,
          sequence: order.sequence,
        });

        if (matchResult.fills.length === 0 && !matchResult.stpTriggered) {
          eventBus.publish("orderbook:changed", {
            marketSymbol: market.symbol,
            snapshot: book.getSnapshot(20),
          });

          return {
            order,
            wallet: withWalletTotal(wallet),
            idempotentReplay: false,
          };
        }

        try {
          const settled = await tradeRepository.settleMatchedOrder({
            takerOrderId: order.id,
            takerUserId: order.userId,
            market,
            fills: matchResult.fills,
            stpTriggered: matchResult.stpTriggered,
          });

          for (const trade of settled.trades) {
            eventBus.publish("trade:executed", {
              marketSymbol: market.symbol,
              trade: serializePublicTrade(trade),
            });
          }

          if (settled.trades.length > 0) {
            eventBus.publish("orderbook:changed", {
              marketSymbol: market.symbol,
              snapshot: book.getSnapshot(20),
            });
          }

          return {
            order: settled.takerOrder,
            wallet: withWalletTotal(settled.takerWallet),
            idempotentReplay: false,
          };
        } catch (error) {
          // Restore in-memory order book from Postgres truth if settlement aborted
          await tradeService.rehydrateMarketBook(market.id);
          throw error;
        }
      });
    } catch (error) {
      if (isUniqueConstraintError(error)) {
        const concurrentOrder = await orderRepository.findByUserAndIdempotencyKey(
          input.userId,
          idempotencyKey,
        );
        if (concurrentOrder) {
          return this.resolveIdempotentReplay(
            concurrentOrder,
            market,
            input.side,
            price,
            quantity,
            input.userId,
          );
        }
      }
      throw error;
    }
  }

  async cancelOrder(userId: string, orderId: string): Promise<CancelOrderResult> {
    const ownership = await orderRepository.findOrderOwnership(orderId, userId);
    if (!ownership) {
      throw new NotFoundError("Order not found");
    }

    return bookRegistry.runSerialized(ownership.marketId, async (book) => {
      const { order, wallet } = await orderRepository.cancelOrder(orderId, userId);
      book.removeOrder(orderId);

      eventBus.publish("orderbook:changed", {
        marketSymbol: order.market.symbol,
        snapshot: book.getSnapshot(20),
      });

      return {
        order,
        wallet: withWalletTotal(wallet),
      };
    });
  }

  async getUserOrders(userId: string, filters: ListOrdersFilter = {}): Promise<OrderRecord[]> {
    return orderRepository.findAllByUserId(userId, filters);
  }

  async getUserOrderById(userId: string, orderId: string): Promise<OrderRecord> {
    const order = await orderRepository.findByIdAndUserId(orderId, userId);
    if (!order) {
      throw new NotFoundError("Order not found");
    }
    return order;
  }
}

export const orderService = new OrderService();

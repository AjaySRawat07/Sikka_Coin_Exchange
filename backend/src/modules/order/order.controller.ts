import type { Request, Response, NextFunction } from "express";
import { orderService } from "./order.service.js";
import {
  createOrderBodySchema,
  idempotencyHeaderSchema,
  listOrdersQuerySchema,
  orderIdParamSchema,
} from "./order.schema.js";
import type { OrderRecord, SerializedOrder } from "./order.types.js";
import { serializeWallet } from "../wallet/wallet.controller.js";
import { formatZodErrors } from "../../common/utils/validation.js";
import { UnauthorizedError } from "../../utils/errors.js";

function serializeOrder(order: OrderRecord): SerializedOrder {
  return {
    id: order.id,
    userId: order.userId,
    marketId: order.marketId,
    marketSymbol: order.market.symbol,
    marketScope: order.market.scope ?? "STANDARD",
    side: order.side,
    type: order.type,
    status: order.status,
    price: order.price.toFixed(),
    quantity: order.quantity.toFixed(),
    filledQuantity: order.filledQuantity.toFixed(),
    lockedAsset: order.lockedAsset,
    lockedAmount: order.lockedAmount.toFixed(order.lockedAsset.precision),
    remainingLockedAmount: order.remainingLockedAmount.toFixed(order.lockedAsset.precision),
    idempotencyKey: order.idempotencyKey,
    sequence: order.sequence.toString(),
    cancelledAt: order.cancelledAt,
    createdAt: order.createdAt,
    updatedAt: order.updatedAt,
  };
}

export class OrderController {
  async createOrder(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      if (!req.auth) {
        throw new UnauthorizedError("Authentication required");
      }

      const keyResult = idempotencyHeaderSchema.safeParse(req.headers["idempotency-key"]);
      if (!keyResult.success) {
        res.status(400).json({
          success: false,
          message: keyResult.error.issues[0]?.message ?? "Idempotency-Key header is required",
        });
        return;
      }

      const bodyResult = createOrderBodySchema.safeParse(req.body);
      if (!bodyResult.success) {
        res.status(400).json({
          success: false,
          message: "Validation failed",
          errors: formatZodErrors(bodyResult.error),
        });
        return;
      }

      const result = await orderService.placeLimitOrder({
        userId: req.auth.userId,
        marketSymbol: bodyResult.data.marketSymbol,
        side: bodyResult.data.side,
        price: bodyResult.data.price,
        quantity: bodyResult.data.quantity,
        idempotencyKey: keyResult.data,
      });

      res.status(result.idempotentReplay ? 200 : 201).json({
        success: true,
        message: result.idempotentReplay
          ? "Order already placed"
          : "Limit order placed and funds locked",
        data: {
          order: serializeOrder(result.order),
          wallet: serializeWallet(result.wallet),
        },
      });
    } catch (error) {
      next(error);
    }
  }

  async cancelOrder(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      if (!req.auth) {
        throw new UnauthorizedError("Authentication required");
      }

      const paramResult = orderIdParamSchema.safeParse(req.params);
      if (!paramResult.success) {
        res.status(400).json({
          success: false,
          message: paramResult.error.issues[0]?.message ?? "Invalid order ID",
        });
        return;
      }

      const result = await orderService.cancelOrder(req.auth.userId, paramResult.data.id);

      res.status(200).json({
        success: true,
        message: "Order cancelled and remaining funds unlocked",
        data: {
          order: serializeOrder(result.order),
          wallet: serializeWallet(result.wallet),
        },
      });
    } catch (error) {
      next(error);
    }
  }

  async getOrders(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      if (!req.auth) {
        throw new UnauthorizedError("Authentication required");
      }

      const queryResult = listOrdersQuerySchema.safeParse(req.query);
      if (!queryResult.success) {
        res.status(400).json({
          success: false,
          message: "Validation failed",
          errors: formatZodErrors(queryResult.error),
        });
        return;
      }

      const orders = await orderService.getUserOrders(req.auth.userId, queryResult.data);

      res.status(200).json({
        success: true,
        data: {
          orders: orders.map(serializeOrder),
        },
      });
    } catch (error) {
      next(error);
    }
  }

  async getOrderById(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      if (!req.auth) {
        throw new UnauthorizedError("Authentication required");
      }

      const paramResult = orderIdParamSchema.safeParse(req.params);
      if (!paramResult.success) {
        res.status(400).json({
          success: false,
          message: paramResult.error.issues[0]?.message ?? "Invalid order ID",
        });
        return;
      }

      const order = await orderService.getUserOrderById(req.auth.userId, paramResult.data.id);

      res.status(200).json({
        success: true,
        data: {
          order: serializeOrder(order),
        },
      });
    } catch (error) {
      next(error);
    }
  }
}

export const orderController = new OrderController();

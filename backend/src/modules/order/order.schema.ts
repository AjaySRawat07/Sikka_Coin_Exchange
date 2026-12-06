import { z } from "zod";
import { OrderSide, OrderStatus } from "@prisma/client";
import {
  idempotencyHeaderSchema,
  marketSymbolSchema,
  positiveAmountSchema,
  uuidSchema,
} from "../../common/schemas/financial.schema.js";

export const createOrderBodySchema = z.object({
  marketSymbol: marketSymbolSchema,
  side: z.nativeEnum(OrderSide, { message: "Side must be BUY or SELL" }),
  type: z.literal("LIMIT").optional().default("LIMIT"),
  price: positiveAmountSchema("Price"),
  quantity: positiveAmountSchema("Quantity"),
});

export { idempotencyHeaderSchema };

export const orderIdParamSchema = z.object({
  id: uuidSchema("order ID"),
});

export const listOrdersQuerySchema = z.object({
  marketSymbol: marketSymbolSchema.optional(),
  status: z.nativeEnum(OrderStatus).optional(),
});

export type CreateOrderBody = z.infer<typeof createOrderBodySchema>;
export type OrderIdParam = z.infer<typeof orderIdParamSchema>;
export type ListOrdersQuery = z.infer<typeof listOrdersQuerySchema>;

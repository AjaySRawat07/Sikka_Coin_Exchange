import { z } from "zod";
import {
  assetSymbolSchema,
  idempotencyHeaderSchema,
  positiveAmountSchema,
  uuidSchema,
} from "../../common/schemas/financial.schema.js";

export const createDepositBodySchema = z.object({
  assetSymbol: assetSymbolSchema,
  amount: positiveAmountSchema("Amount"),
});

export { idempotencyHeaderSchema };

export const depositIdParamSchema = z.object({
  id: uuidSchema("deposit ID"),
});

export type CreateDepositBody = z.infer<typeof createDepositBodySchema>;
export type DepositIdParam = z.infer<typeof depositIdParamSchema>;

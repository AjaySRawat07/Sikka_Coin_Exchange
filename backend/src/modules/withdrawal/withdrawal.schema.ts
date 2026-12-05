import { z } from "zod";
import {
  assetSymbolSchema,
  idempotencyHeaderSchema,
  positiveAmountSchema,
  uuidSchema,
} from "../../common/schemas/financial.schema.js";

export const createWithdrawalBodySchema = z.object({
  assetSymbol: assetSymbolSchema,
  amount: positiveAmountSchema("Amount"),
  destinationAddress: z
    .string({ message: "Destination address is required" })
    .trim()
    .min(3, "Destination address must be at least 3 characters")
    .max(255, "Destination address cannot exceed 255 characters"),
});

export { idempotencyHeaderSchema };

export const withdrawalIdParamSchema = z.object({
  id: uuidSchema("withdrawal ID"),
});

export type CreateWithdrawalBody = z.infer<typeof createWithdrawalBodySchema>;
export type WithdrawalIdParam = z.infer<typeof withdrawalIdParamSchema>;

import { z } from "zod";
import { marketSymbolSchema } from "../../common/schemas/financial.schema.js";

export const marketSymbolParamSchema = z.object({
  symbol: marketSymbolSchema,
});

export type MarketSymbolParam = z.infer<typeof marketSymbolParamSchema>;

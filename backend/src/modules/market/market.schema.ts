import { z } from "zod";
import { marketSymbolSchema } from "../../common/schemas/financial.schema.js";
import { ALLOWED_CANDLE_INTERVALS } from "../market-data/binance-oracle.client.js";

export const marketSymbolParamSchema = z.object({
  symbol: marketSymbolSchema,
});

export const klinesQuerySchema = z.object({
  interval: z.enum(ALLOWED_CANDLE_INTERVALS).default("1h"),
  limit: z.coerce.number().int().min(10).max(500).default(200),
});

export type MarketSymbolParam = z.infer<typeof marketSymbolParamSchema>;
export type KlinesQuery = z.infer<typeof klinesQuerySchema>;

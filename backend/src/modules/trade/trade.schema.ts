import { z } from "zod";

export const orderbookQuerySchema = z.object({
  depth: z.coerce.number().int().min(1).max(100).default(20),
});

export const tradesQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(200).default(50),
});

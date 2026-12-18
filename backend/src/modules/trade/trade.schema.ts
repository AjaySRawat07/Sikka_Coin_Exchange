import { z } from "zod";

export const orderbookQuerySchema = z.object({
  depth: z.coerce.number().int().min(1).max(100).default(20),
});

export const tradesQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(200).default(50),
  scope: z.enum(["STANDARD", "DEMO"]).optional(),
  marketSymbol: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z0-9]{2,12}_[A-Z0-9]{2,12}$/)
    .optional(),
});

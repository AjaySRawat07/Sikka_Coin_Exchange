import { z } from "zod";

const marketSymbolField = z
  .string()
  .trim()
  .toUpperCase()
  .regex(/^[A-Z0-9]{2,12}_[A-Z0-9]{2,12}$/, "Invalid market symbol");

export const aiMarketSymbolParamSchema = z.object({
  symbol: marketSymbolField,
});

export const aiOrderCheckRequestSchema = z.object({
  marketSymbol: marketSymbolField,
  side: z.enum(["BUY", "SELL"]),
  type: z.literal("LIMIT").optional().default("LIMIT"),
  price: z
    .string()
    .trim()
    .regex(/^\d{1,18}(\.\d{1,18})?$/, "Price must be a positive decimal string"),
  quantity: z
    .string()
    .trim()
    .regex(/^\d{1,18}(\.\d{1,18})?$/, "Quantity must be a positive decimal string"),
});

export const aiBehaviorCoachRequestSchema = z.object({
  scope: z.enum(["DEMO", "STANDARD"]),
});

export const aiChatRequestSchema = z.object({
  message: z.string().trim().min(2, "Message is too short").max(500, "Message exceeds 500 chars"),
  symbol: marketSymbolField.default("BTC_VUSD"),
  interval: z.enum(["1m", "5m", "15m", "1h", "4h", "1d"]).default("15m"),
  scope: z.enum(["DEMO", "STANDARD"]).optional(),
  orderDraft: z
    .object({
      side: z.enum(["BUY", "SELL"]),
      price: z.string().trim().max(40).default(""),
      quantity: z.string().trim().max(40).default(""),
    })
    .optional(),
  guestContext: z
    .object({
      balances: z.record(
        z.string().max(12),
        z.object({
          available: z.string().max(40),
          locked: z.string().max(40),
        }),
      ),
      openOrdersCount: z.number().int().min(0).max(500).default(0),
    })
    .optional(),
});

export type AiChatRequestInput = z.infer<typeof aiChatRequestSchema>;

import { z } from "zod";

export const assetSymbolSchema = z
  .string({ message: "Asset symbol is required" })
  .trim()
  .toUpperCase()
  .min(1, "Asset symbol is required")
  .max(16, "Asset symbol cannot exceed 16 characters")
  .regex(/^[A-Z0-9]+$/, "Asset symbol must be alphanumeric");

export const marketSymbolSchema = z
  .string({ message: "Market symbol is required" })
  .trim()
  .toUpperCase()
  .min(3, "Market symbol is invalid")
  .max(32, "Market symbol cannot exceed 32 characters")
  .regex(/^[A-Z0-9]+_[A-Z0-9]+$/, "Market symbol must be formatted like BTC_USDT");

export function positiveAmountSchema(fieldLabel: string = "Amount") {
  return z
    .string({ message: `${fieldLabel} is required` })
    .trim()
    .regex(
      /^\d{1,18}(\.\d{1,18})?$/,
      `${fieldLabel} must be a positive decimal string with up to 18 integer and 18 decimal digits`,
    )
    .refine((val) => /[1-9]/.test(val), `${fieldLabel} must be greater than zero`);
}

export const idempotencyHeaderSchema = z
  .string({ message: "Idempotency-Key header is required" })
  .trim()
  .min(1, "Idempotency-Key header is required")
  .max(128, "Idempotency-Key cannot exceed 128 characters");

export function uuidSchema(fieldLabel: string = "ID") {
  return z.string({ message: `${fieldLabel} is required` }).uuid(`Invalid ${fieldLabel}`);
}

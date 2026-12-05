import { z } from "zod";

export const assetSymbolParamSchema = z.object({
  assetSymbol: z
    .string({ message: "Asset symbol is required" })
    .trim()
    .toUpperCase()
    .min(1, "Asset symbol is required")
    .max(16, "Asset symbol cannot exceed 16 characters")
    .regex(/^[A-Z0-9]+$/, "Asset symbol must be alphanumeric"),
});

export type AssetSymbolParam = z.infer<typeof assetSymbolParamSchema>;

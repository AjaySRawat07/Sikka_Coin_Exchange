import { z } from "zod";
import { WalletScope } from "@prisma/client";

export const assetSymbolParamSchema = z.object({
  assetSymbol: z
    .string({ message: "Asset symbol is required" })
    .trim()
    .toUpperCase()
    .min(1, "Asset symbol is required")
    .max(16, "Asset symbol cannot exceed 16 characters")
    .regex(/^[A-Z0-9]+$/, "Asset symbol must be alphanumeric"),
});

export const walletScopeQuerySchema = z.object({
  scope: z.nativeEnum(WalletScope).optional(),
});

export type AssetSymbolParam = z.infer<typeof assetSymbolParamSchema>;
export type WalletScopeQuery = z.infer<typeof walletScopeQuerySchema>;

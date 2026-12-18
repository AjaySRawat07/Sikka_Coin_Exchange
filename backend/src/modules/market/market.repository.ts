import type { Prisma } from "@prisma/client";
import prisma from "../../config/prisma.js";
import type { MarketRecord } from "./market.types.js";

const marketSelect = {
  id: true,
  symbol: true,
  scope: true,
  baseAssetId: true,
  quoteAssetId: true,
  status: true,
  tickSize: true,
  stepSize: true,
  minQty: true,
  minNotional: true,
  makerFeeRate: true,
  takerFeeRate: true,
  externalSymbol: true,
  createdAt: true,
  updatedAt: true,
  baseAsset: {
    select: {
      id: true,
      symbol: true,
      name: true,
      type: true,
      precision: true,
      isVirtual: true,
      logoSymbol: true,
    },
  },
  quoteAsset: {
    select: {
      id: true,
      symbol: true,
      name: true,
      type: true,
      precision: true,
      isVirtual: true,
      logoSymbol: true,
    },
  },
} satisfies Prisma.MarketSelect;

export class MarketRepository {
  async findAll(): Promise<MarketRecord[]> {
    return prisma.market.findMany({
      select: marketSelect,
      orderBy: { symbol: "asc" },
    });
  }

  async findBySymbol(symbol: string): Promise<MarketRecord | null> {
    return prisma.market.findUnique({
      where: { symbol },
      select: marketSelect,
    });
  }
}

export const marketRepository = new MarketRepository();

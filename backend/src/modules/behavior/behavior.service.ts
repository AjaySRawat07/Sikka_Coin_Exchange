import { WalletScope } from "@prisma/client";
import prisma from "../../config/prisma.js";
import {
  calculateBehaviorProfile,
  type BehaviorFillInput,
  type BehaviorProfile,
  type BehaviorScope,
} from "./behavior.calculator.js";

export class BehaviorService {
  async getUserBehaviorProfile(
    userId: string,
    scope: BehaviorScope,
  ): Promise<BehaviorProfile> {
    const dbScope = scope === "DEMO" ? WalletScope.DEMO : WalletScope.STANDARD;

    // Strictly read-only query isolated by Market.scope
    const rows = await prisma.trade.findMany({
      where: {
        OR: [{ buyerId: userId }, { sellerId: userId }],
        market: { scope: dbScope },
      },
      select: {
        id: true,
        buyOrderId: true,
        sellOrderId: true,
        buyerId: true,
        makerOrderId: true,
        price: true,
        quantity: true,
        quoteAmount: true,
        buyerFee: true,
        sellerFee: true,
        sequence: true,
        createdAt: true,
        market: {
          select: {
            symbol: true,
          },
        },
      },
      orderBy: { sequence: "asc" },
      take: 1_000,
    });

    const fills: BehaviorFillInput[] = rows.map((row) => {
      const isBuyer = row.buyerId === userId;
      const userOrderId = isBuyer ? row.buyOrderId : row.sellOrderId;
      const userFee = isBuyer ? row.buyerFee : row.sellerFee;

      return {
        id: row.id,
        marketSymbol: row.market.symbol,
        side: isBuyer ? "BUY" : "SELL",
        role: userOrderId === row.makerOrderId ? "MAKER" : "TAKER",
        price: row.price.toFixed(),
        quantity: row.quantity.toFixed(),
        quoteAmount: row.quoteAmount.toFixed(),
        userFee: userFee.toFixed(),
        executedAt: row.createdAt,
        sequence: row.sequence,
      };
    });

    return calculateBehaviorProfile({ scope, trades: fills });
  }
}

export const behaviorService = new BehaviorService();

import type { PublicTradePayload } from "../realtime/realtime.types.js";
import type { TradeRecord } from "./trade.types.js";

export function serializePublicTrade(trade: TradeRecord): PublicTradePayload {
  return {
    id: trade.id,
    marketSymbol: trade.market.symbol,
    price: trade.price.toFixed(),
    quantity: trade.quantity.toFixed(),
    quoteAmount: trade.quoteAmount.toFixed(),
    takerSide: trade.takerOrderId === trade.buyOrderId ? "BUY" : "SELL",
    sequence: trade.sequence.toString(),
    createdAt: trade.createdAt.toISOString(),
  };
}

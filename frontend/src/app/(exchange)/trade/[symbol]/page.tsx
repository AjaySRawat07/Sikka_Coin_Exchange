import { Suspense } from "react";
import { TerminalWorkspace } from "@/features/orders/terminal-workspace";
import TradeLoading from "@/app/(exchange)/trade/[symbol]/loading";

const PRE_RENDERED_SYMBOLS = [
  "BTC_VUSD",
  "ETH_VUSD",
  "SOL_VUSD",
  "BNB_VUSD",
  "XRP_VUSD",
  "ADA_VUSD",
  "DOGE_VUSD",
  "LTC_VUSD",
  "BTC_USDT",
  "ETH_USDT",
  "SOL_USDT",
  "BNB_USDT",
  "XRP_USDT",
  "ADA_USDT",
  "DOGE_USDT",
  "LTC_USDT",
];

export function generateStaticParams() {
  return PRE_RENDERED_SYMBOLS.map((symbol) => ({ symbol }));
}

async function TradeSymbolResolver({
  params,
}: {
  params: Promise<{ symbol: string }>;
}) {
  const { symbol } = await params;
  return <TerminalWorkspace symbol={symbol} />;
}

export default function TradePage({
  params,
}: {
  params: Promise<{ symbol: string }>;
}) {
  return (
    <Suspense fallback={<TradeLoading />}>
      <TradeSymbolResolver params={params} />
    </Suspense>
  );
}

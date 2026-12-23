import { Suspense } from "react";
import { notFound } from "next/navigation";
import { PreviewTerminal } from "../../../_components/preview-terminal";
import {
  isDesignPreviewEnabled,
  parseDirection,
} from "../../../_lib/preview-config";

export function generateStaticParams() {
  return [{ direction: "a" }, { direction: "b" }, { direction: "c" }];
}

async function TradeResolver({
  params,
}: {
  params: Promise<{ direction: string }>;
}) {
  if (!isDesignPreviewEnabled()) {
    notFound();
  }

  const { direction } = await params;
  const parsed = parseDirection(direction);
  if (!parsed) {
    notFound();
  }

  return <PreviewTerminal dir={parsed} />;
}

export default function DirectionTradePage({
  params,
}: {
  params: Promise<{ direction: string }>;
}) {
  return (
    <Suspense fallback={<div className="min-h-screen bg-background" />}>
      <TradeResolver params={params} />
    </Suspense>
  );
}

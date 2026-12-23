import { Suspense } from "react";
import { notFound } from "next/navigation";
import { PreviewLanding } from "../../../_components/preview-landing";
import {
  isDesignPreviewEnabled,
  parseDirection,
} from "../../../_lib/preview-config";

export function generateStaticParams() {
  return [{ direction: "a" }, { direction: "b" }, { direction: "c" }];
}

async function LandingResolver({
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

  return <PreviewLanding dir={parsed} />;
}

export default function DirectionLandingPage({
  params,
}: {
  params: Promise<{ direction: string }>;
}) {
  return (
    <Suspense fallback={<div className="min-h-screen bg-background" />}>
      <LandingResolver params={params} />
    </Suspense>
  );
}

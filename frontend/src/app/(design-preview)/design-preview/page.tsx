import { notFound } from "next/navigation";
import { PreviewHub } from "../_components/preview-hub";
import { isDesignPreviewEnabled } from "../_lib/preview-config";

export default function DesignPreviewIndexPage() {
  if (!isDesignPreviewEnabled()) {
    notFound();
  }

  return <PreviewHub />;
}

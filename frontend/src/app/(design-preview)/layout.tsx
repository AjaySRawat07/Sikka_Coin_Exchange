import type { Metadata } from "next";
import type { ReactNode } from "react";
import { notFound } from "next/navigation";
import { Geist, Geist_Mono, IBM_Plex_Mono } from "next/font/google";
import { isDesignPreviewEnabled } from "./_lib/preview-config";
import "./preview.css";

const geist = Geist({
  variable: "--font-geist",
  subsets: ["latin"],
  weight: ["400", "500", "600"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
  weight: ["400", "500", "600"],
});

const ibmPlexMono = IBM_Plex_Mono({
  variable: "--font-ibm-plex-mono",
  subsets: ["latin"],
  weight: ["400", "500", "600"],
});

export const metadata: Metadata = {
  title: "Sikka Exchange | Design Preview (Round 1)",
  robots: { index: false, follow: false },
};

export default function DesignPreviewLayout({
  children,
}: {
  children: ReactNode;
}) {
  if (!isDesignPreviewEnabled()) {
    notFound();
  }

  return (
    <div
      className={`${geist.variable} ${geistMono.variable} ${ibmPlexMono.variable} min-h-screen`}
    >
      {children}
    </div>
  );
}

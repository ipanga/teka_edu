import type { Metadata, Viewport } from "next";
import { canUseV2Foundations } from "@/server/v2/feature";
import { connection } from "next/server";
import type { ReactNode } from "react";
import "./globals.css";

export const metadata: Metadata = {
  title: { default: "Teka Edu", template: "%s · Teka Edu" },
  description: "Accompagner son enfant en français, un soir à la fois.",
  robots: { index: false, follow: false },
  referrer: "no-referrer",
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: "#FAF8F2",
};

export default async function RootLayout({ children }: { children: ReactNode }) {
  // Every page is rendered per request: the CSP nonce (src/proxy.ts) and the
  // server-side session checks require dynamic rendering; nothing private is cached.
  await connection();
  return (
    // TEKA-V2-P07B: the Oka identity (src/app/styles/oka-theme.css) only where V2 is enabled; V1 production unchanged.
    <html lang="fr" data-theme={canUseV2Foundations() ? "oka" : undefined}>
      <body>
        <a className="skip-link" href="#main">
          Aller au contenu
        </a>
        {children}
      </body>
    </html>
  );
}

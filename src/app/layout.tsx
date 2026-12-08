import type { Metadata, Viewport } from "next";
import { siteIdentity } from "@/server/config/site-identity";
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
    // TEKA-V2-P07B1: whole-site Oka identity only with the explicit setting TEKA_V2_SITE_IDENTITY=oka (default off).
    // Without it, oka-theme.css still applies per household (V2 family shell) and on child screens; V1 unchanged.
    <html lang="fr" data-theme={siteIdentity() === "oka" ? "oka" : undefined}>
      <body>
        <a className="skip-link" href="#main">
          Aller au contenu
        </a>
        {children}
      </body>
    </html>
  );
}

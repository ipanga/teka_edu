import type { Metadata } from "next";
import { LegalPage } from "@/components/legal/LegalPage";

export const metadata: Metadata = { title: "Confidentialité (projet)" };

export default function PrivacyPage() {
  return <LegalPage doc="confidentialite" />;
}

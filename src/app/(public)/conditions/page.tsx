import type { Metadata } from "next";
import { LegalPage } from "@/components/legal/LegalPage";

export const metadata: Metadata = { title: "Conditions d’utilisation" };

export default function TermsPage() {
  return <LegalPage doc="conditions" />;
}

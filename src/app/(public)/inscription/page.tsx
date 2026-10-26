import type { Metadata } from "next";
import { RegisterForm } from "@/components/forms/RegisterForm";
import { returnSuite } from "@/shared/links";

export const metadata: Metadata = { title: "Créer un compte parent" };

export default async function RegisterPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  // Fixed allowlist (src/shared/links.ts): only "invitation" is honoured.
  return <RegisterForm suite={returnSuite((await searchParams).suite)} />;
}

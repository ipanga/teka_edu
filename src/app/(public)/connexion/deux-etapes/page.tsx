import type { Metadata } from "next";
import { MfaFlow } from "@/components/mfa/MfaFlow";
import { returnSuite } from "@/shared/links";

export const metadata: Metadata = { title: "Vérification en deux étapes" };

/**
 * Second step of sign-in (Phase 3B.3). Nothing about the adult or the challenge is
 * rendered by the server: the page reads the challenge state itself (POST
 * /api/v1/mfa/state, limited cookie). Only the fixed return target of the allowlist is
 * honoured (no URL from the request).
 */
export default async function MfaPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const suite = returnSuite((await searchParams).suite);
  return <MfaFlow suite={suite} />;
}

import type { Metadata } from "next";
import { MfaFlow } from "@/components/mfa/MfaFlow";
import { returnSuite } from "@/shared/links";
import { safeReturnPath } from "@/shared/return-to";

export const metadata: Metadata = { title: "Vérification en deux étapes" };

/**
 * Second step of sign-in (Phase 3B.3). Nothing about the adult or the challenge is
 * rendered by the server: the page reads the challenge state itself (POST
 * /api/v1/mfa/state, limited cookie). Only the fixed return target of the allowlist is
 * honoured, plus (Workstream A) the strictly validated editorial return path
 * (src/shared/return-to.ts: same-origin /pedagogie paths only, never a URL).
 */
export default async function MfaPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const sp = await searchParams;
  const suite = returnSuite(sp.suite);
  return <MfaFlow suite={suite} retour={suite ? null : safeReturnPath(sp.retour)} />;
}

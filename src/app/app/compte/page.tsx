import type { Metadata } from "next";
import { AccountSettings } from "@/components/account/AccountSettings";
import { AppShell } from "@/components/shell/AppShell";
import { loadAccountShell } from "@/server/pages/family";

export const metadata: Metadata = { title: "Mon compte" };

/**
 * Account settings (Phase 3B.3). The server only resolves the actor and the shell (an adult
 * without any household, or staff without a family, is served without being sent to
 * household creation); the account data itself is read by the page from the account API.
 */
export default async function AccountPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { actor, household, households } = await loadAccountShell(await searchParams);
  return (
    <AppShell current="compte" email={actor.email} household={household ?? undefined} households={households}>
      <AccountSettings />
    </AppShell>
  );
}

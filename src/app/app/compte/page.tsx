import type { Metadata } from "next";
import { AccountSettings } from "@/components/account/AccountSettings";
import { AppShell } from "@/components/shell/AppShell";
import { SignOutButton } from "@/components/shell/SignOutButton";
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
    <AppShell
      current="compte"
      email={actor.email}
      household={household ?? undefined}
      households={households}
      // TEKA-V2-P07C: a staff-only account (no household) gets the staff menu, never the family one.
      staffOnly={households.length === 0 && actor.staffRoles.length > 0 ? actor.staffRoles : undefined}
    >
      {/* TEKA-V2-P07B: on phone and tablet (no sidebar) sign-out was only reachable as « Fermer cette session » far
          down the page; the same real sign-out button is shown first there (hidden where the sidebar shows it). */}
      <div className="narrow-signout">
        <SignOutButton variant="secondary" />
      </div>
      <AccountSettings />
    </AppShell>
  );
}

import type { Metadata } from "next";
import Link from "next/link";
import { AddChildForm } from "@/components/children/AddChildForm";
import { AppShell } from "@/components/shell/AppShell";
import { Icon } from "@/components/ui/Icon";
import { loadFamilyContext } from "@/server/pages/family";
import { listChildren } from "@/server/services/children";
import { canUseV2 } from "@/server/v2/feature";
import { familyHref } from "@/shared/links";

export const metadata: Metadata = { title: "Ajouter un enfant" };

/**
 * Owner only (the API decides again: 403 for a caregiver, 404 for a non-member). The form
 * creates the child in the DISPLAYED household, the one named by the link that led here.
 */
export default async function AddChildPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { actor, household, households, data: loaded, mode } = await loadFamilyContext(
    async (a, tx, d) => ({
      list: await listChildren(tx, a, d.displayed.id),
      // TEKA-V2-P07B: the class offer of a V2 family (no V2 module while V2 is off).
      offer: canUseV2() ? await (await import("@/server/v2/pilot/family")).pilotEnrollmentOffer(tx, d.displayed.id) : null,
    }),
    undefined,
    { searchParams: await searchParams },
  );
  const data = loaded?.list;
  const owner = household.myRole === "owner";
  const back = familyHref(mode === "v2" ? "/app/enfants" : "/app", household.id);
  return (
    <AppShell current="enfants" email={actor.email} household={household} households={households}>
      <div className="page-head">
        <Link className="back-link" href={back}>
          <Icon name="back" />
          Mes enfants
        </Link>
        <h1>Ajouter un enfant</h1>
      </div>
      <div className="onboarding-body">
        {owner ? (
          <AddChildForm
            householdId={household.id}
            existingNames={(data?.children ?? []).map((c) => c.preferredName)}
            v2Offer={mode === "v2" ? (loaded?.offer ?? null) : null}
          />
        ) : (
          <div className="denied" role="alert">
            <span className="icon-wrap">
              <Icon name="lock" className="icon-lg" />
            </span>
            <h2>Action réservée au propriétaire du foyer</h2>
            <p>Seul le propriétaire du foyer peut ajouter un profil d’enfant.</p>
            <Link className="btn btn-secondary" href={back}>
              <Icon name="back" />
              Revenir
            </Link>
          </div>
        )}
      </div>
    </AppShell>
  );
}

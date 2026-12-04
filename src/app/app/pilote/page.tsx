import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { AppShell, householdLabel } from "@/components/shell/AppShell";
import { Icon } from "@/components/ui/Icon";
import { Notice } from "@/components/ui/Notice";
import { PilotChildList } from "@/components/v2/pilot-family/PilotChildList";
import { FAMILY_COPY as C } from "@/components/v2/pilot-family/copy";
import f from "@/components/v2/pilot-family/pilot-family.module.css";
import { canUseV2Foundations } from "@/server/v2/feature";
import { familyHref } from "@/shared/links";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Pilote V2" };

/**
 * TEKA-V2-P03 family pilot entry (fixture only; docs/v2-phase03/PAGES.md).
 * Gate FIRST: with canUseV2Foundations() false the page is the generic 404, decided before the
 * search params, the session, the actor, the database or any family module (dynamic imports on
 * the enabled branch only). Enabled: the existing family context of the displayed household and
 * its readable ACTIVE children (listChildren), each linking to /app/pilote/[childId].
 */
export default async function PilotEntryPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  if (!canUseV2Foundations()) notFound();
  const [{ loadFamilyContext }, { listChildren }] = await Promise.all([import("@/server/pages/family"), import("@/server/services/children")]);
  const { actor, household, households, data } = await loadFamilyContext((a, tx, d) => listChildren(tx, a, d.displayed.id), undefined, { searchParams: await searchParams });
  const hid = household.id;
  const owner = household.myRole === "owner";
  const entries = (data?.children ?? [])
    .filter((c) => c.archivedAt === null)
    .map((c) => ({
      id: c.id,
      preferredName: c.preferredName,
      access: c.access,
      href: familyHref(`/app/pilote/${c.id}`, hid),
    }));
  return (
    <AppShell current="enfants" email={actor.email} household={household} households={households}>
      <div className={f.landing}>
        <div className={`page-head ${f.hero}`}>
          <Link className="back-link" href={familyHref("/app", hid)}>
            <Icon name="back" />
            {C.backToChildren}
          </Link>
          <div className={f.heroBody}>
            <span className={f.heroMark} aria-hidden="true">
              <Icon name="sprout" />
            </span>
            <div className={f.heroText}>
              <p className="eyebrow">
                <Icon name="home" />
                {householdLabel(household)}
              </p>
              <h1 className={f.heroTitle}>{C.entryTitle}</h1>
              <p className={f.heroLede}>{C.entryLede}</p>
            </div>
          </div>
        </div>
        <div className="stack-lg">
          {entries.length > 0 ? (
            <PilotChildList entries={entries} />
          ) : (
            <section className="empty" aria-labelledby="pilot-empty-h">
              <span className="empty-icon">
                <Icon name="users" />
              </span>
              <h2 id="pilot-empty-h">{owner ? C.entryEmptyOwner : C.entryEmptyCaregiver}</h2>
            </section>
          )}
          <Notice tone="ochre" icon="info" role="note">
            <p>{C.entryFixture}</p>
          </Notice>
        </div>
      </div>
    </AppShell>
  );
}

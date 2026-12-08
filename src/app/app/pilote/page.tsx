import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { AppShell } from "@/components/shell/AppShell";
import { PilotChildList } from "@/components/v2/pilot-family/PilotChildList";
import { FAMILY_COPY as C } from "@/components/v2/pilot-family/copy";
import { loadMascotSrc } from "@/components/v2/pilot-family/mascot-art";
import { Brand, OriginalIcon } from "@/components/v2/pilot-family/original";
import f from "@/components/v2/pilot-family/pilot-family.module.css";
import "@/components/v2/pilot-family/pilot-immersive.css";
import "@/components/v2/pilot-phase01/phase01.css";
import { Icon } from "@/components/ui/Icon";
import { canUseV2 } from "@/server/v2/feature";
import { familyHref } from "@/shared/links";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Qui joue aujourd’hui ?" };

/**
 * TEKA-V2-P03 family pilot entry (fixture only; docs/v2-phase03/PAGES.md), in the Phase 01
 * « Qui joue ? » composition (white parent bar, cream canvas, child cards).
 * Gate FIRST: with canUseV2() false the page is the generic 404, decided before the
 * search params, the session, the actor, the database or any family module (dynamic imports on
 * the enabled branch only). Enabled: the existing family context of the displayed household and
 * its readable ACTIVE children (listChildren), each linking to /app/pilote/[childId].
 */
export default async function PilotEntryPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  if (!canUseV2()) notFound();
  const [{ loadFamilyContext }, { listChildren }, { pilotGradesOf }] = await Promise.all([
    import("@/server/pages/family"),
    import("@/server/services/children"),
    import("@/server/v2/pilot/family"),
  ]);
  const { actor, household, households, data: loaded } = await loadFamilyContext(
    async (a, tx, d) => ({ list: await listChildren(tx, a, d.displayed.id), grades: await pilotGradesOf(tx, d.displayed.id) }),
    undefined,
    { searchParams: await searchParams },
  );
  const data = loaded?.list;
  const hid = household.id;
  const owner = household.myRole === "owner";
  const entries = (data?.children ?? [])
    .filter((c) => c.archivedAt === null)
    .map((c) => ({
      id: c.id,
      preferredName: c.preferredName,
      access: c.access,
      grade: loaded?.grades.get(c.id) ?? null,
      href: familyHref(`/app/pilote/${c.id}`, hid),
    }));
  const mascotSrc = await loadMascotSrc();
  return (
    <AppShell current="jouer" email={actor.email} household={household} households={households}>
      <div className="teka-phase01" data-pilot-parent="" data-pilot-chooser="">
        <div className="screen screen--parent">
          <header className="parent-bar">
            <Brand mascotSrc={mascotSrc} />
            {/* TEKA-V2-P07B: this page is the family home; the adult pages stay one tap away. */}
            <nav className={f.parentNav} aria-label="Espace parents">
              <Link className={`btn btn--soft ${f.linkButton}`} href={familyHref("/app/pilote/calendrier", hid)}>
                <Icon name="calendar" />
                Calendrier
              </Link>
              <Link className={`btn btn--soft ${f.linkButton}`} href={familyHref("/app/pilote/progression", hid)}>
                <Icon name="chart" />
                Progression
              </Link>
              <Link className={`btn btn--soft ${f.linkButton}`} href={familyHref("/app/compte", hid)}>
                <Icon name="user" />
                Mon compte
              </Link>
            </nav>
          </header>
          <div className="parent-body">
            <h1 tabIndex={-1}>{C.entryTitle}</h1>
            <p className="lead">{C.chooserLead}</p>
            {entries.length > 0 ? (
              <PilotChildList entries={entries} />
            ) : (
              <div className={f.stack}>
                <p className="empty-note">{owner ? C.entryEmptyOwner : C.entryEmptyCaregiver}</p>
                {owner ? (
                  <Link className={`btn btn--primary ${f.linkButton}`} href={familyHref("/app/enfants/ajouter", hid)}>
                    <Icon name="plus" />
                    {C.addChild}
                  </Link>
                ) : null}
              </div>
            )}
            <details className="parent-help">
              <summary>{C.helpHeading}</summary>
              <ul>
                {C.helpTips.map((t) => (
                  <li key={t}>{t}</li>
                ))}
              </ul>
            </details>
            <Link className={`btn btn--soft ${f.linkButton}`} href={familyHref("/app/enfants", hid)}>
              <OriginalIcon name="people" />
              {C.manageChildren}
            </Link>
          </div>
        </div>
      </div>
    </AppShell>
  );
}

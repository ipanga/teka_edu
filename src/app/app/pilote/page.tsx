import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { AppShell, householdLabel } from "@/components/shell/AppShell";
import { PilotChildList } from "@/components/v2/pilot-family/PilotChildList";
import { FAMILY_COPY as C } from "@/components/v2/pilot-family/copy";
import { loadMascotSrc } from "@/components/v2/pilot-family/mascot-art";
import { Brand, OriginalIcon } from "@/components/v2/pilot-family/original";
import f from "@/components/v2/pilot-family/pilot-family.module.css";
import "@/components/v2/pilot-family/pilot-immersive.css";
import "@/components/v2/pilot-phase01/phase01.css";
import { canUseV2Foundations } from "@/server/v2/feature";
import { familyHref } from "@/shared/links";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Pilote V2" };

/**
 * TEKA-V2-P03 family pilot entry (fixture only; docs/v2-phase03/PAGES.md), in the Phase 01
 * « Qui joue ? » composition (white parent bar, cream canvas, child cards).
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
  const mascotSrc = await loadMascotSrc();
  return (
    <AppShell current="enfants" email={actor.email} household={household} households={households}>
      <div className="teka-phase01" data-pilot-parent="" data-pilot-chooser="">
        <div className="screen screen--parent">
          <header className="parent-bar">
            <Brand mascotSrc={mascotSrc} />
            <span className="proto-tag">{C.pilotTag}</span>
          </header>
          <div className="parent-body">
            <h1 tabIndex={-1}>{C.entryTitle}</h1>
            <p className="lead">{C.chooserLead}</p>
            {entries.length > 0 ? <PilotChildList entries={entries} /> : <p className="empty-note">{owner ? C.entryEmptyOwner : C.entryEmptyCaregiver}</p>}
            <details className="parent-help">
              <summary>{C.helpHeading}</summary>
              <ul>
                {C.helpTips.map((t) => (
                  <li key={t}>{t}</li>
                ))}
              </ul>
            </details>
            <p className="muted" role="note">
              {householdLabel(household)} · {C.entryFixture}
            </p>
            <Link className={`btn btn--soft ${f.linkButton}`} href={familyHref("/app", hid)}>
              <OriginalIcon name="back" />
              {C.backToChildren}
            </Link>
          </div>
        </div>
      </div>
    </AppShell>
  );
}

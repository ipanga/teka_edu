import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { AppShell } from "@/components/shell/AppShell";
import { loadMascotSrc } from "@/components/v2/pilot-family/mascot-art";
import { PilotLibrary } from "@/components/v2/pilot-library/PilotLibrary";
import { canUseV2 } from "@/server/v2/feature";
import { lessonParam } from "@/shared/contracts/v2/pilot-transport";
import { familyHref } from "@/shared/links";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Bibliothèque" };

/**
 * Pilot « Bibliothèque » of ONE child (fixture only). Gate FIRST (generic 404 before params, session,
 * actor, database or family modules). The child is authorised on the server as on the child page;
 * the list is read in the same request-context transaction (src/server/v2/pilot/library.ts).
 */
export default async function PilotLibraryPage({
  params,
  searchParams,
}: {
  params: Promise<{ childId: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  if (!canUseV2()) notFound();
  const [{ loadFamilyContext }, { getChild }, { pilotLibraryView }] = await Promise.all([
    import("@/server/pages/family"),
    import("@/server/services/children"),
    import("@/server/v2/pilot/library"),
  ]);
  const { childId } = await params;
  const sp = await searchParams;
  const ctx = await loadFamilyContext(
    async (a, tx) => {
      const r = await getChild(tx, a, childId);
      if (r.kind !== "ok" || r.child.archivedAt !== null) return null;
      return { child: r.child, library: await pilotLibraryView(tx, a, r.child.id) };
    },
    (d) => d?.child.householdId ?? null,
    { searchParams: sp },
  );
  if (!ctx.data) notFound();
  const { child, library } = ctx.data;
  const hid = child.householdId;
  const mascotSrc = await loadMascotSrc();
  return (
    <AppShell current="jouer" email={ctx.actor.email} household={ctx.household} households={ctx.households}>
      <PilotLibrary
        view={library}
        homeHref={familyHref(`/app/pilote/${child.id}`, hid)}
        switchHref={familyHref("/app/pilote", hid)}
        mascotSrc={mascotSrc ?? undefined}
        initialMonth={typeof sp.mois === "string" ? sp.mois : null}
        initialLesson={lessonParam(sp.lecon)}
      />
    </AppShell>
  );
}

import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { AppShell, householdLabel } from "@/components/shell/AppShell";
import { PilotFamilyChild } from "@/components/v2/pilot-family/PilotFamilyChild";
import { loadMascotSrc } from "@/components/v2/pilot-family/mascot-art";
import { canUseV2 } from "@/server/v2/feature";
import { lessonParam } from "@/shared/contracts/v2/pilot-transport";
import { familyHref } from "@/shared/links";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Le jardin d’Oka" };

/**
 * TEKA-V2-P03 family pilot of ONE child (fixture only; docs/v2-phase03/PAGES.md).
 * Gate FIRST (generic 404 before params, session, actor, database or family modules). Enabled:
 * the child is authorised on the server with the existing family helpers against its OWN
 * household (getChild: unknown, other household, not granted = the same 404, naming nobody);
 * an archived child is a 404 too (the pilot is for active children only). The page renders the
 * shell, the child's preferred name (the single h1) and the client view; every pilot datum comes
 * from the pilot API through the shared transport. Decorative artwork is read after authorisation.
 */
export default async function PilotChildPage({
  params,
  searchParams,
}: {
  params: Promise<{ childId: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  if (!canUseV2()) notFound();
  const [{ loadFamilyContext }, { getChild, listChildren }] = await Promise.all([import("@/server/pages/family"), import("@/server/services/children")]);
  const { childId } = await params;
  const sp = await searchParams;
  const ctx = await loadFamilyContext(
    async (a, tx) => {
      const r = await getChild(tx, a, childId);
      if (r.kind !== "ok") return null;
      // The child's place in the chooser list, so that the same portrait follows them.
      const list = await listChildren(tx, a, r.child.householdId);
      const active = (list?.children ?? []).filter((c) => c.archivedAt === null);
      return { child: r.child, position: active.findIndex((c) => c.id === r.child.id) };
    },
    (d) => d?.child.householdId ?? null,
    { searchParams: sp },
  );
  const child = ctx.data?.child;
  if (!child || child.archivedAt !== null) notFound();
  const hid = child.householdId;
  const { loadChooserArt } = await import("@/components/v2/pilot-family/chooser-art");
  const [art, mascotSrc] = await Promise.all([loadChooserArt(), loadMascotSrc()]);
  const position = ctx.data?.position ?? -1;
  const portrait = position >= 0 && art.portraits.length > 0 ? (art.portraits[position % art.portraits.length] ?? null) : null;
  return (
    <AppShell current="jouer" email={ctx.actor.email} household={ctx.household} households={ctx.households}>
      <h1 className="sr-only">{child.preferredName}</h1>
      <PilotFamilyChild
        childId={child.id}
        childName={child.preferredName}
        initialLesson={lessonParam(sp.lecon)}
        initialParent={sp.parents === "1"}
        hrefs={{
          pilot: familyHref("/app/pilote", hid),
          profile: familyHref(`/app/enfants/${child.id}/modifier`, hid),
          library: familyHref(`/app/pilote/${child.id}/bibliotheque`, hid),
          mouse: familyHref(`/app/pilote/${child.id}/souris`, hid),
          calendar: familyHref(`/app/pilote/calendrier?enfant=${child.id}`, hid),
          progress: familyHref(`/app/pilote/progression?enfant=${child.id}`, hid),
        }}
        avatarSrc={portrait?.src ?? null}
        mascotSrc={mascotSrc ?? undefined}
        householdNote={ctx.aligned ? `Foyer affiché : ${householdLabel(ctx.household)}, celui de ce profil.` : null}
      />
    </AppShell>
  );
}

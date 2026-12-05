import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { AppShell } from "@/components/shell/AppShell";
import { loadMascotSrc } from "@/components/v2/pilot-family/mascot-art";
import { TUTORIAL_CLIPS, type NarrationClip, type NarrationKey } from "@/components/v2/pilot-tutorial/logic";
import { MouseTutorial } from "@/components/v2/pilot-tutorial/MouseTutorial";
import { canUseV2Foundations } from "@/server/v2/feature";
import { familyHref } from "@/shared/links";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Apprendre la souris" };

/**
 * Same-origin src and exact transcript of each clip the guarded manifest holds. An unusable manifest
 * or a missing entry just leaves that clip out. The bytes are verified by the clip route.
 */
async function loadNarration(childId: string): Promise<Partial<Record<NarrationKey, NarrationClip>>> {
  const narration: Partial<Record<NarrationKey, NarrationClip>> = {};
  try {
    const { loadPilotMediaIndex } = await import("@/server/v2/pilot/media");
    const loaded = await loadPilotMediaIndex();
    if (!loaded.ok) return narration;
    for (const [key, clip] of Object.entries(TUTORIAL_CLIPS)) {
      const entry = loaded.index.byRef.get(clip.ref);
      if (entry?.kind !== "audio" || entry.transcriptFr !== clip.textFr) continue;
      narration[key as NarrationKey] = { src: `/api/v2/pilot/tutorial/${childId}/${clip.slug}`, transcriptFr: entry.transcriptFr };
    }
  } catch {
    // Narration is optional: the written sentences stand alone.
  }
  return narration;
}

/**
 * Mouse tutorial of ONE child. Same gate and child authorisation as the child home (../page.tsx):
 * gate first, then getChild against the child's own household; unknown, not granted or archived is
 * the same 404. Reads only; the tutorial records nothing.
 */
export default async function PilotMouseTutorialPage({
  params,
  searchParams,
}: {
  params: Promise<{ childId: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  if (!canUseV2Foundations()) notFound();
  const [{ loadFamilyContext }, { getChild }] = await Promise.all([import("@/server/pages/family"), import("@/server/services/children")]);
  const { childId } = await params;
  const sp = await searchParams;
  const ctx = await loadFamilyContext(
    async (a, tx) => {
      const r = await getChild(tx, a, childId);
      return r.kind === "ok" ? r.child : null;
    },
    (child) => child?.householdId ?? null,
    { searchParams: sp },
  );
  const child = ctx.data;
  if (!child || child.archivedAt !== null) notFound();
  const hid = child.householdId;
  const [mascotSrc, narration] = await Promise.all([loadMascotSrc(), loadNarration(child.id)]);
  return (
    <AppShell current="enfants" email={ctx.actor.email} household={ctx.household} households={ctx.households}>
      <MouseTutorial hrefs={{ home: familyHref(`/app/pilote/${child.id}`, hid), chooser: familyHref("/app/pilote", hid) }} mascotSrc={mascotSrc} narration={narration} />
    </AppShell>
  );
}

/**
 * Phase 3D.3 editorial E2E: the JSON import FILE of a FICTIONAL month, built from the REAL
 * planned slots and tags of the sealed projection of this run's disposable database (privileged
 * read, ground truth only) and the test-only synthetic lessons of tests/fixtures/editorial. Never
 * real monthly content; every text carries the « [FICTIF] » label the frozen SQL guards require.
 *
 * Illustrations: the two accepted original Phase 2 renditions (different bytes). The two PS
 * lessons below carry BOTH images at the lesson level AND both at activity 2 (valid: only a
 * duplicate (media, place) pair is refused), so every place has two different references.
 */
import { fixtureQuery } from "../../e2e/support";
import { fixtureAsset, secondFixtureAsset, syntheticLesson } from "../../fixtures/editorial/package";
import type { LessonContent, SlotTag } from "@/shared/contracts/lesson";

export const IMAGE_A = fixtureAsset();
export const IMAGE_B = secondFixtureAsset();
export const ILLUSTRATED = ["2026-09-02", "2026-09-03"] as const;

/** The corrected alt text of image A in a LATER revision (same bytes, new descriptor). */
export const ALT_A_CORRECTED = "[FICTIF] Texte alternatif corrigé : un adulte et un enfant jouent ensemble sur un tapis.";

const PLACES = [
  { mediaSha256: IMAGE_A.mediaSha256, activityIndex: null },
  { mediaSha256: IMAGE_B.mediaSha256, activityIndex: null },
  { mediaSha256: IMAGE_A.mediaSha256, activityIndex: 2 },
  { mediaSha256: IMAGE_B.mediaSha256, activityIndex: 2 },
];

const asset = (a: typeof IMAGE_A, altFr?: string) => {
  const { bytes: _bytes, ...rest } = a;
  void _bytes;
  return altFr ? { ...rest, altFr } : rest;
};

/**
 * The import file text of the fictional month. `levels` restricts it (an incomplete file);
 * `altA` replaces image A's alt text (same bytes); `variant` marks the lesson titles.
 */
export async function monthFile(month: string, opts: { levels?: ("PS" | "GS")[]; altA?: string; variant?: string } = {}): Promise<string> {
  const slots = await fixtureQuery<{ level: "PS" | "GS"; date: string }>(
    "select s.level, s.date::text as date from lesson_slot s join curriculum_revision r on r.id = s.curriculum_revision_id and r.sealed where s.month = $1 order by 1, 2",
    [month],
  );
  const lessons: LessonContent[] = [];
  for (const s of slots.filter((x) => !opts.levels || opts.levels.includes(x.level))) {
    const tags = await fixtureQuery<{ kind: SlotTag["kind"]; competency_id: string; readiness_check: boolean }>(
      "select t.kind, t.competency_id, t.readiness_check from lesson_slot_tag t join curriculum_revision r on r.id = t.curriculum_revision_id and r.sealed where t.level = $1 and t.date = $2::date",
      [s.level, s.date],
    );
    const illustrated = s.level === "PS" && (ILLUSTRATED as readonly string[]).includes(s.date);
    lessons.push(
      syntheticLesson(
        s.level,
        s.date,
        tags.map((x) => ({ kind: x.kind, competencyId: x.competency_id, readinessCheck: x.readiness_check })),
        { variant: opts.variant, illustrations: illustrated ? PLACES : undefined },
      ),
    );
  }
  return JSON.stringify({ lessons, assets: [asset(IMAGE_A, opts.altA), asset(IMAGE_B)] }, null, 1);
}

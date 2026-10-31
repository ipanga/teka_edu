/**
 * Phase 3E rehearsal E2E: the JSON import FILE of the canonical-SHAPED SYNTHETIC September (22 PS +
 * 22 GS guides), built from the REAL planned slots and tags of the sealed projection of this run's
 * disposable database (privileged read, ground truth only) and the separate rehearsal builder
 * (tests/fixtures/editorial/rehearsal.ts). Every title, asset description and decision text carries
 * « [ESSAI SYNTHÉTIQUE] »; nothing carries « [FICTIF] ». Never real monthly content.
 */
import { fixtureQuery } from "../../e2e/support";
import { rehearsalAsset, rehearsalLesson } from "../../fixtures/editorial/rehearsal";
import type { LessonContent, SlotTag } from "@/shared/contracts/lesson";

export const R_IMAGE = rehearsalAsset();
export const R_ILLUSTRATED = "2026-09-03";

export async function rehearsalMonthFile(month: string, opts: { variant?: string; fictifTitleAt?: string } = {}): Promise<string> {
  const slots = await fixtureQuery<{ level: "PS" | "GS"; date: string }>(
    "select s.level, s.date::text as date from lesson_slot s join curriculum_revision r on r.id = s.curriculum_revision_id and r.sealed where s.month = $1 order by 1, 2",
    [month],
  );
  const lessons: LessonContent[] = [];
  for (const s of slots) {
    const tags = await fixtureQuery<{ kind: SlotTag["kind"]; competency_id: string; readiness_check: boolean }>(
      "select t.kind, t.competency_id, t.readiness_check from lesson_slot_tag t join curriculum_revision r on r.id = t.curriculum_revision_id and r.sealed where t.level = $1 and t.date = $2::date",
      [s.level, s.date],
    );
    const l = rehearsalLesson(
      s.level,
      s.date,
      tags.map((x) => ({ kind: x.kind, competencyId: x.competency_id, readinessCheck: x.readiness_check })),
      { variant: opts.variant, illustrations: s.level === "PS" && s.date === R_ILLUSTRATED ? [{ mediaSha256: R_IMAGE.mediaSha256, activityIndex: null }] : undefined },
    );
    // Negative control only: a forbidden fixture marker in one lesson of an otherwise valid file.
    if (opts.fictifTitleAt === `${s.level}:${s.date}`) l.childSentence = "[FICTIF] marqueur interdit dans une répétition.";
    lessons.push(l);
  }
  const { bytes: _bytes, ...asset } = R_IMAGE;
  void _bytes;
  return JSON.stringify({ lessons, assets: [asset] }, null, 1);
}

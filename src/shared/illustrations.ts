/**
 * Phase 3D.3: an illustration as rendered: its private, authorised, no-store source (the child's
 * scoped endpoint on parent screens, the editorial preview endpoint in /pedagogie) and the alt
 * text of the descriptor bound to THIS lesson's own revision (never another revision's).
 */
import type { LessonIllustration } from "./contracts/learning";

export type ShownIllustration = { src: string; alt: string; width: number; height: number; activityIndex: number | null };

/** Maps a lesson's revision-bound descriptors to rendered images through `src(mediaSha256)`. */
export function shownIllustrations(list: readonly LessonIllustration[], src: (mediaSha256: string) => string): ShownIllustration[] {
  return list.map((i) => ({ src: src(i.mediaSha256), alt: i.altFr, width: i.width, height: i.height, activityIndex: i.activityIndex }));
}

/** "PS:2026-09-03" keys of a lesson choice back to the API's lesson references, in a stable order. */
export function lessonRefs(chosen: Iterable<string>): { level: "PS" | "GS"; date: string }[] {
  return [...chosen].sort().map((k) => {
    const [level, date] = k.split(":") as ["PS" | "GS", string];
    return { level, date };
  });
}

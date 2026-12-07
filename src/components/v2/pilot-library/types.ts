/** Plain data handed by the server page to the library (no adult, household or other child). */
import type { PilotMediaAssets, PilotPlayerLesson } from "@/components/v2/pilot/types";
import type { LibraryDomainCode } from "./domains";

export type LibraryStatus = "new" | "in-progress" | "completed";

export interface LibraryEntry {
  lessonVersionId: string;
  /** Assignment date (YYYY-MM-DD). Shown on the card, so lessons sharing a title stay distinguishable. */
  date?: string;
  /** The date is a learning day inside a preschool vacation: an optional activity (never late, nothing to catch up). */
  duringVacation?: boolean;
  titleFr: string;
  domain: LibraryDomainCode;
  /** The DAILY record's state, read only: revision never changes it. */
  status: LibraryStatus;
  cover: { src: string; widthPx: number; heightPx: number } | null;
  intro: { src: string; transcriptFr: string } | null;
  /** null when this adult may not run activities for the child (read only). */
  play: { lesson: PilotPlayerLesson; media: PilotMediaAssets } | null;
}

export interface LibraryView {
  enabled: boolean;
  gradeCode: "PS" | "MS" | "GS" | null;
  canPlay: boolean;
  entries: LibraryEntry[];
}

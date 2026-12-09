/**
 * TEKA-V2-P07D1 (owner order §6.4): the ONE French spelling of the three preschool classes, for every screen, V1 and V2.
 * Canonical V2 copy = the teka_v2.grade display names (src/server/db/schema/v2.ts): « Petite section », « Moyenne section »,
 * « Grande section » (capital initial, lower-case « section »). Every label map of the app reads from here; running text
 * uses the lower-case form (« en petite section »), which is the same spelling.
 */
export type ClassCode = "PS" | "MS" | "GS";

export const CLASS_LABEL_FR: Readonly<Record<ClassCode, string>> = Object.freeze({
  PS: "Petite section",
  MS: "Moyenne section",
  GS: "Grande section",
});

/** Lower-case form for running text: « en petite section ». */
export function classInTextFr(code: ClassCode): string {
  return CLASS_LABEL_FR[code].toLowerCase();
}

/** « Petite section, Moyenne section ou Grande section » (conj « ou ») / « … et Grande section » (conj « et »). */
export function classListFr(codes: readonly ClassCode[], conj: "et" | "ou"): string {
  const labels = codes.map((c) => CLASS_LABEL_FR[c]);
  return labels.length < 2 ? (labels[0] ?? "") : `${labels.slice(0, -1).join(", ")} ${conj} ${labels[labels.length - 1]}`;
}

/** The classes in school order with their label: [["PS", "Petite section"], ["MS", …], ["GS", …]]. */
export const CLASS_ENTRIES_FR: readonly (readonly [ClassCode, string])[] = (["PS", "MS", "GS"] as const).map((c) => [c, CLASS_LABEL_FR[c]] as const);

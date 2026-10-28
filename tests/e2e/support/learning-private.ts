/**
 * Phase 3C.4 fix 04 (C4-SOURCE-CODEFRAME-PRIVATE): the FICTIONAL private values learning.spec.ts
 * types or expects (child names, observation notes), kept OUT of the spec's source text.
 *
 * Playwright builds code frames from the failing spec FILE, after secretStep has already
 * redacted the error: `error.snippet` of the JSON report (2 lines above, 3 below the failing
 * line) and the « Test source » of error-context.md (100 lines on each side). A private literal
 * written in the spec near a failing line was copied into both (Root's full run: line 471 next
 * to the failing line 469). Here the spec only holds the constant NAMES, never the values.
 *
 * No import on purpose: the privacy gate (scripts/e2e/privacy-gate.ts) reads this list to
 * check that no guarded spec source contains any of these values or name parts; the spec
 * registers every value as PRIVATE when it loads (registerPrivate), before any use.
 */
export const LEARNING_NAMES = {
  flowA: "Élodie-Iris Ngalula",
  flowB: "Bénédicte Kabeya",
  faults: "Chantal-Ünal Mbuyi",
  session: "Dieudonné-Ève Tshala",
  switchA: "Gédéon-Aimé Lukusa",
  switchB: "Hortense-Zoé Mwamba",
  history: "Joséphine-Ilunga Kasongo",
  pending: "Lætitia-Ophélie Kalonji",
  optional: "Noémie-Béatrice Ilunga",
  catchup: "Kévin-Noël Banza",
} as const;

export const LEARNING_NOTES = {
  first: "Première note fictive : « il a compté » à 100 %\nsur deux lignes",
  empty: "Deuxième note fictive après une réponse vide",
  shape: "Troisième note fictive, réponse de forme inattendue",
  lost: "Quatrième note fictive, réponse perdue après l’enregistrement",
  unreadable: "Cinquième note fictive, refus illisible",
  neverReceived: "Correction fictive jamais reçue : « pas encore vu » à 9 h",
  otherForm: "Observation fictive indépendante pendant la correction",
  impossibleInstant: "Observation fictive à l’instant impossible",
} as const;

/** The first word of a name (« Élodie-Iris »), for a link whose accessible name holds more. */
export const firstName = (name: string): string => name.split(" ")[0]!;

/** Every whole value, plus each name part and note line: none may appear in a guarded spec source. */
export function learningPrivateLiterals(): string[] {
  const out = new Set<string>();
  for (const n of Object.values(LEARNING_NAMES)) {
    out.add(n);
    for (const part of n.split(" ")) if (part.length >= 6) out.add(part);
  }
  for (const v of Object.values(LEARNING_NOTES)) {
    out.add(v);
    for (const line of v.split("\n")) if (line.length >= 6) out.add(line);
  }
  return [...out];
}

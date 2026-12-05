/**
 * Educational domains of the pilot library. The domain is the first segment of an objective id of the
 * catalog (content/v2/foundations/cycle1-objectives.json: "<DOMAIN>.<FAMILY>.<GRADE>.<nn>"), read from
 * this fixed allowlist. One exception: the family "C1.VIVRE" is a domain as a whole (no other "C1"
 * family is). Anything else has no domain (and is not listed). Pure.
 */
export const LIBRARY_DOMAINS = [
  { code: "LAN", labelFr: "Langage" },
  { code: "MAT", labelFr: "Mathématiques" },
  { code: "ART", labelFr: "Arts" },
  { code: "PHY", labelFr: "Activité physique" },
  { code: "TEM", labelFr: "Le temps et l’espace" },
  { code: "VIV", labelFr: "Le monde vivant et la matière" },
  { code: "EVAR", labelFr: "Vie affective et relations" },
  { code: "C1.VIVRE", labelFr: "Vivre ensemble" },
] as const;

export type LibraryDomainCode = (typeof LIBRARY_DOMAINS)[number]["code"];

const OBJECTIVE_ID = /^(?:([A-Z]+)\.[A-Z]+|(C1\.VIVRE))\.(PS|MS|GS)\.\d{2}$/;

/**
 * The domain of a lesson (its first objective's), or null when any objective id is malformed, belongs
 * to another grade, or the first one's domain is not allowlisted.
 */
export function libraryDomainOf(objectiveIds: readonly string[], gradeCode: string): LibraryDomainCode | null {
  const parts = objectiveIds.map((id) => OBJECTIVE_ID.exec(id));
  if (parts.length === 0 || parts.some((m) => m === null || m[3] !== gradeCode)) return null;
  const first = parts[0]![1] ?? parts[0]![2];
  return LIBRARY_DOMAINS.find((d) => d.code === first)?.code ?? null;
}

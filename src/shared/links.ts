/**
 * Family links carry the DISPLAYED household (Phase 3B.2, correction R44
 * DISPLAY-ALIGN-PERSISTENCE): « Mes enfants », « Mon foyer », « Mon compte », the brand,
 * back links and child links all name the household the current page displays, so general
 * navigation keeps showing it - whatever a cookie or an earlier request did. The value is
 * a display hint only: the server re-validates it against the adult's CURRENT memberships
 * on every page (src/server/pages/family.ts) and never uses it to authorise anything; a
 * child page always displays the child's own household.
 */
export const DISPLAY_PARAM = "foyer";

/**
 * Where sign-in / sign-up may return to, from a FIXED allowlist (never a URL from the
 * request: no open redirect). Only the generic invitation page exists (Phase 3B.2).
 */
export const RETURN_SUITES = { invitation: "/invitation" } as const;
export type ReturnSuite = keyof typeof RETURN_SUITES;

export function returnSuite(value: string | string[] | undefined): ReturnSuite | null {
  return value === "invitation" ? "invitation" : null;
}

export function familyHref(path: string, householdId: string | null | undefined): string {
  if (!householdId) return path;
  return `${path}${path.includes("?") ? "&" : "?"}${DISPLAY_PARAM}=${encodeURIComponent(householdId)}`;
}

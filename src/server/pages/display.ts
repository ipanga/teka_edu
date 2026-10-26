import type { HouseholdView } from "@/shared/contracts/households";

/**
 * Request header carrying the page's display hint (the `foyer` query parameter of family
 * links, src/shared/links.ts). Set ONLY by the proxy (src/proxy.ts), which overwrites or
 * removes any client-sent value: "invalid" for a malformed value, a lower-case uuid
 * otherwise. Pages and the not-found boundary read the same hint from it.
 */
export const DISPLAY_HINT_HEADER = "x-teka-display-household";

export type DisplayPick = { kind: "ok"; household: HouseholdView; aligned: boolean } | { kind: "missing" };
export type BasePick = { kind: "ok"; household: HouseholdView } | { kind: "missing" } | { kind: "none" };

/**
 * Which household a family page displays when it is not about a resource (pure rule, see
 * loadFamilyContext). Correction R44 (DISPLAY-ALIGN-PERSISTENCE):
 * - a display hint from the page's link names one of `households`: that household;
 * - a hint naming anything else (not a member any more, never one, malformed): "missing"
 *   (the caller re-reads the memberships, then fails closed) - NEVER another household
 *   instead, so a page reached from household B's context can never silently show A;
 * - no hint (plain entry, e.g. after sign-in): the display cookie if it names one of
 *   `households`, else the owned household, else the first one.
 */
export function pickBaseHousehold(households: readonly HouseholdView[], hint: string | null, cookie: string | null): BasePick {
  if (households.length === 0) return { kind: "none" };
  if (hint !== null) {
    const h = households.find((x) => x.id === hint);
    return h ? { kind: "ok", household: h } : { kind: "missing" };
  }
  return { kind: "ok", household: households.find((h) => h.id === cookie) ?? households.find((h) => h.myRole === "owner") ?? households[0]! };
}

/**
 * Which household a family page displays (pure rule, see loadFamilyContext).
 * - no resource: the remembered household;
 * - a resource household that is one of `households`: that household (aligned when it is
 *   not the remembered one);
 * - a resource household ABSENT from `households`: "missing". Never the remembered
 *   household instead: displaying another household around a resource would mislabel
 *   whose data the page shows. The caller re-reads the memberships or fails closed (404).
 */
export function pickDisplayedHousehold(households: readonly HouseholdView[], remembered: HouseholdView, resourceHouseholdId: string | null): DisplayPick {
  if (resourceHouseholdId === null) return { kind: "ok", household: remembered, aligned: false };
  const resource = households.find((h) => h.id === resourceHouseholdId);
  if (!resource) return { kind: "missing" };
  return { kind: "ok", household: resource, aligned: resource.id !== remembered.id };
}

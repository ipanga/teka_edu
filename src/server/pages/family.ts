import { cookies, headers } from "next/headers";
import { notFound, redirect } from "next/navigation";
import type { Actor } from "../actor/actor";
import { DISPLAY_HOUSEHOLD_COOKIE } from "../config/cookies";
import type { ContextTx } from "../db/context";
import { listMyHouseholds } from "../services/households";
import type { HouseholdView } from "@/shared/contracts/households";
import { DISPLAY_PARAM } from "@/shared/links";
import { canUseV2 } from "../v2/feature";
import { withPageContext } from "./actor";
import { decideFamilyMode, decideOnboardingMode, type FamilyMode } from "./family-mode";
import { DISPLAY_HINT_HEADER, pickBaseHousehold, pickDisplayedHousehold, type BasePick } from "./display";

export type FamilyContext<T> = {
  actor: Actor;
  households: HouseholdView[];
  /** The household the page displays (always one of `households`). */
  household: HouseholdView;
  /** True when a resource page displays its own household instead of the remembered one. */
  aligned: boolean;
  data: T;
  /** TEKA-V2-P07B: the family experience of the displayed household (./family-mode). */
  mode: FamilyMode;
};

/**
 * How a page treats a display hint that names no current household of the adult:
 * "strict" (every family page): 404, never another household instead; "lenient" (the
 * « Profil introuvable » boundary, which must render): ignored, default display.
 */
export type HintMode = "strict" | "lenient";

/**
 * Family pages: the actor, their households and the household being displayed.
 *
 * Display rule (non-authoritative, Phase 2B "display context only"; correction R44):
 * - a page about a resource (a child) passes `resourceHouseholdId` = the household of the
 *   AUTHORISED resource row: that household is displayed ("Foyer affiché : …, celui de
 *   ce profil") whatever was displayed before;
 * - otherwise the display hint of the page's link (`?foyer=`, forwarded by the proxy):
 *   every family link names the displayed household, so general navigation keeps it;
 *   a hint that is not one of the adult's CURRENT households is a 404 (strict pages);
 * - otherwise (plain entry) the display cookie, if it names one of the adult's current
 *   households, else the owned household, else the first one.
 * Nothing here writes a cookie (RSC cannot): the cookie changes only through the
 * explicit, acknowledged switcher (POST /api/v1/display-household). No best-effort
 * background write exists any more, so a delayed or failed request can never make a later
 * page drift back to another household.
 *
 * The resource is authorised by `load` in statements AFTER the membership list was read
 * (each statement has its own snapshot). If its household is absent from that list, the
 * list is read again in the same transaction; still absent, the page is a 404. The page
 * never falls back to displaying another (remembered) household around the resource.
 */
export async function loadFamilyContext<T = null>(
  load?: (actor: Actor, tx: ContextTx, display: { households: HouseholdView[]; displayed: HouseholdView }) => Promise<T>,
  resourceHouseholdId?: (data: T) => string | null,
  opts: { hint?: HintMode; searchParams?: Record<string, string | string[] | undefined> } = {},
): Promise<FamilyContext<T>> {
  const cookie = (await cookies()).get(DISPLAY_HOUSEHOLD_COOKIE)?.value ?? null;
  // The page's own query (robust for every request kind) or, for the not-found boundary,
  // the proxy-forwarded copy of it.
  const rawHint = opts.searchParams ? normalizeHint(opts.searchParams[DISPLAY_PARAM]) : (await headers()).get(DISPLAY_HINT_HEADER);
  const mode: HintMode = opts.hint ?? "strict";
  const { actor, data } = await withPageContext(async (a, tx) => {
    let households = await listMyHouseholds(tx, a);
    let base: BasePick = pickBaseHousehold(households, rawHint, cookie);
    if (base.kind === "missing") {
      households = await listMyHouseholds(tx, a);
      base = pickBaseHousehold(households, rawHint, cookie);
    }
    // A resource page displays the resource's household anyway; the lenient boundary must
    // render: both ignore a hint that names no current household (never displayed).
    if (base.kind === "missing" && (resourceHouseholdId || mode === "lenient")) base = pickBaseHousehold(households, null, cookie);
    if (base.kind === "none") return null;
    if (base.kind === "missing") return { households, d: null as T, pick: { kind: "missing" } as const, mode: "v1" as const };
    const remembered = base.household;
    const d = load ? await load(a, tx, { households, displayed: remembered }) : (null as T);
    const resourceId = resourceHouseholdId ? resourceHouseholdId(d) : null;
    let pick = pickDisplayedHousehold(households, remembered, resourceId);
    if (pick.kind === "missing") {
      households = await listMyHouseholds(tx, a);
      pick = pickDisplayedHousehold(households, remembered, resourceId);
    }
    const familyMode = pick.kind === "missing" ? ("v1" as const) : await decideFamilyMode(tx, pick.household.id);
    return { households, d, pick, mode: familyMode };
  });
  if (!data) redirect("/bienvenue");
  if (data.pick.kind === "missing") notFound();
  return { actor, households: data.households, household: data.pick.household, aligned: data.pick.aligned, data: data.d, mode: data.mode };
}

/**
 * The account page (Phase 3B.3): the same actor and display rule as loadFamilyContext, but
 * an adult WITHOUT any household (a parent before onboarding, staff without a family) is
 * served too, with no household in the shell - never redirected to household creation. A
 * hint that names no current household is still a 404 when the adult has households.
 */
export async function loadAccountShell(searchParams: Record<string, string | string[] | undefined>): Promise<{ actor: Actor; households: HouseholdView[]; household: HouseholdView | null }> {
  const cookie = (await cookies()).get(DISPLAY_HOUSEHOLD_COOKIE)?.value ?? null;
  const rawHint = normalizeHint(searchParams[DISPLAY_PARAM]);
  const { actor, data } = await withPageContext(async (a, tx) => {
    let households = await listMyHouseholds(tx, a);
    let base = pickBaseHousehold(households, rawHint, cookie);
    if (base.kind === "missing") {
      households = await listMyHouseholds(tx, a);
      base = pickBaseHousehold(households, rawHint, cookie);
    }
    await decideFamilyMode(tx, base.kind === "ok" ? base.household.id : null);
    return { households, base };
  });
  if (data.base.kind === "missing") notFound();
  return { actor, households: data.households, household: data.base.kind === "ok" ? data.base.household : null };
}

/**
 * TEKA-V2-P07D (TD-7): the onboarding page (/bienvenue). Same actor resolution as requireFamilyActor; an adult who owns
 * a household is told so (the page redirects to /app). Otherwise the family mode of the shell is decided here, so a V2
 * adult sees the V2 navigation (decideOnboardingMode); V1 and V2-off render exactly as before (mode "v1").
 */
export async function loadOnboardingShell(): Promise<{ actor: Actor; owner: boolean }> {
  const cookie = (await cookies()).get(DISPLAY_HOUSEHOLD_COOKIE)?.value ?? null;
  const { actor, data } = await withPageContext(async (a, tx) => {
    if (a.memberships.some((m) => m.role === "owner")) return { owner: true };
    // V2 off (production today): no household query at all, the shell stays V1 exactly as before (07-D review MINOR).
    if (!canUseV2()) return { owner: false };
    const households = await listMyHouseholds(tx, a);
    const base = pickBaseHousehold(households, null, cookie);
    await decideOnboardingMode(tx, base.kind === "ok" ? base.household.id : null);
    return { owner: false };
  });
  return { actor, owner: data.owner };
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Same normalisation as the proxy: absent -> null, malformed or repeated -> "invalid". */
export function normalizeHint(value: string | string[] | undefined): string | null {
  if (value === undefined) return null;
  if (typeof value !== "string" || !UUID.test(value)) return "invalid";
  return value.toLowerCase();
}

const DATE_FR = new Intl.DateTimeFormat("fr-FR", { dateStyle: "long", timeZone: "Africa/Kinshasa" });
const DATETIME_FR = new Intl.DateTimeFormat("fr-FR", { dateStyle: "long", timeStyle: "short", timeZone: "Africa/Kinshasa" });
const DAY_FR = new Intl.DateTimeFormat("fr-FR", { dateStyle: "long", timeZone: "UTC" });

export function formatDateFr(iso: string | Date): string {
  return DATE_FR.format(typeof iso === "string" ? new Date(iso) : iso);
}
export function formatDateTimeFr(d: Date): string {
  return DATETIME_FR.format(d);
}
/** A calendar day "YYYY-MM-DD" (no time zone shift). */
export function formatDayFr(day: string): string {
  return DAY_FR.format(new Date(`${day}T00:00:00Z`));
}

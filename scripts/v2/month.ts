/**
 * V2 monthly package validator, parameterized by month (read-only, offline). Generalizes the December 2026
 * validator (scripts/v2/december.ts keeps its API as a thin wrapper over MONTHS.december).
 *
 *   tsx scripts/v2/month.ts <december|october|november|january> [matrix | batch <1-5> | full] [--json]
 *
 * Reads the month's coverage TSV, the V2 foundations, the illustration library index, the month's new-illustration
 * manifest (plus the manifests of earlier months whose new art may be reused) and the authoring candidates under
 * content/v2/<month>/<date>/<grade>.json. Each candidate goes through the SHARED pilot package check (the same code
 * the editorial API uses), then the month rules: calendar slots, month-scheduled objectives, evidence modes,
 * objective coverage, unique lesson ids, consistent media definitions, and automated parts of the educator rubric (a
 * demonstration must not show a scored answer; answer positions vary). Months configured with `otherMonths` also
 * refuse a lesson title or a scored item set already used by those months (NEXT-MONTHS rule "no duplicate lesson").
 * No database, network or environment; writes nothing. A clean run means "technically consistent", never approved,
 * reviewed, released or published.
 */
import { lstatSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { z } from "zod";
import {
  canonicalJson,
  checkPilotPackage,
  PILOT_FIXTURE_SCHEMA,
  PILOT_MAX_FILE_BYTES,
  PILOT_PACKAGE_SCHEMA,
  pilotContextFromFoundations,
  pilotFixture,
  pilotMediaRequests,
  pilotSourcesFromTexts,
  type PilotAuthoringContext,
  type PilotVersionCandidate,
} from "../../src/server/v2/pilot/authoring";
import { expandCalendar } from "../../src/server/v2/planning/calendar";
import { loadFoundations } from "../../src/server/v2/planning/foundations";
import { duplicatesOf, recordVersion } from "../../src/shared/contracts/v2/common";
import { lessonId } from "../../src/shared/contracts/v2/lessons";
import { PILOT_KINDS } from "../../src/shared/contracts/v2/pilot";
import { parseCoverage, type CoverageRow } from "./september";

export const MONTH_CANDIDATE_SCHEMA = "teka-v2-month-candidate/1" as const;
const GRADES = ["PS", "MS", "GS"] as const;
const KIND_SET = new Set<string>(PILOT_KINDS);

/** Everything that differs from one month to the next. */
export type MonthConfig = {
  /** Lower-case English name, also the CLI argument and the content folder name. */
  name: string;
  /** "YYYY-MM". */
  month: string;
  /** Three-letter media code: MED2-<CODE>-V-… audio, MED2-<CODE>-ART-… new pictures. */
  code: string;
  dir: string;
  coverage: string;
  library: string;
  newArt: string;
  /** Earlier months' new-art manifests whose (non-rejected) pictures this month may reuse. */
  reusedArt: readonly string[];
  /** Earlier months' lesson folders: a title or a scored item set used there is refused here. Empty = no check. */
  otherMonths: readonly string[];
  /**
   * Also refuse NEAR-duplicates of earlier months' scored items (nearItemSignature, choiceOverlap): the same question on
   * pictures that differ only by month prefix, colour of a shape or ribbon, layout or size, or a listen-and-choose item
   * with the same answer picture and all but one of the same choices. Off for the months validated before it existed.
   */
  nearDuplicates?: boolean;
  /**
   * Also check answer positions per grade (answerPositionIssues) and that order_sequence labels do not sort into the
   * answer order (labelOrderIssue). Off for the months validated before these rules existed (the player shows choices
   * in authored order; earlier months are left as approved).
   */
  structuralCues?: boolean;
  /** Eligible dates per batch (calendar weeks). */
  batchDates: readonly number[];
  eligibleDates: number;
};

export const MONTHS = {
  december: {
    name: "december",
    month: "2026-12",
    code: "DEC",
    dir: "content/v2/december",
    coverage: "docs/v2-december/COVERAGE.tsv",
    library: "docs/v2-december/media/illustration-library.tsv",
    newArt: "content/v2/december/illustration-requests.json",
    reusedArt: [],
    otherMonths: [],
    /** Calendar weeks of December 2026: 1–4, 7–11, 14–18, 21–24, 28–31. */
    batchDates: [4, 5, 5, 4, 4],
    eligibleDates: 22,
  },
  october: {
    name: "october",
    month: "2026-10",
    code: "OCT",
    dir: "content/v2/october",
    coverage: "docs/v2-october/COVERAGE.tsv",
    library: "docs/v2-december/media/illustration-library.tsv",
    newArt: "content/v2/october/illustration-requests.json",
    reusedArt: ["content/v2/december/illustration-requests.json"],
    otherMonths: ["content/v2/september", "content/v2/december"],
    /** Calendar weeks of October 2026: 1–2, 5–9, 12–16, 19–23, 26–30. */
    batchDates: [2, 5, 5, 5, 5],
    eligibleDates: 22,
  },
  november: {
    name: "november",
    month: "2026-11",
    code: "NOV",
    dir: "content/v2/november",
    coverage: "docs/v2-november/COVERAGE.tsv",
    library: "docs/v2-december/media/illustration-library.tsv",
    newArt: "content/v2/november/illustration-requests.json",
    reusedArt: ["content/v2/december/illustration-requests.json", "content/v2/october/illustration-requests.json"],
    otherMonths: ["content/v2/september", "content/v2/october", "content/v2/december"],
    /** Calendar weeks of November 2026: 2–6, 9–13, 16–20, 23–27, 30. */
    batchDates: [5, 5, 5, 5, 1],
    eligibleDates: 21,
  },
  january: {
    name: "january",
    month: "2027-01",
    code: "JAN",
    dir: "content/v2/january",
    coverage: "docs/v2-january/COVERAGE.tsv",
    library: "docs/v2-december/media/illustration-library.tsv",
    newArt: "content/v2/january/illustration-requests.json",
    reusedArt: [
      "content/v2/december/illustration-requests.json",
      "content/v2/october/illustration-requests.json",
      "content/v2/november/illustration-requests.json",
    ],
    otherMonths: ["content/v2/september", "content/v2/october", "content/v2/november", "content/v2/december"],
    nearDuplicates: true,
    structuralCues: true,
    /** Calendar weeks of January 2027 (1 and 4 January are statutory holidays): 5–8, 11–15, 18–22, 25–29. */
    batchDates: [4, 5, 5, 5],
    eligibleDates: 19,
  },
} as const satisfies Record<string, MonthConfig>;
export type MonthName = keyof typeof MONTHS;

/** Authoring-only candidate. Strict: no approval, release, review or publication field can ride along. */
export const monthCandidate = z.strictObject({
  schema: z.literal(MONTH_CANDIDATE_SCHEMA),
  status: z.literal("authoring_only"),
  lessonId,
  version: recordVersion,
  fixture: pilotFixture.extend({ provisional: z.literal(true), mediaPinning: z.literal("unpinned") }),
  media: pilotMediaRequests,
});

/** One new illustration to be produced (Codex/ChatGPT or local), shared across lessons of the month. */
export function newArtManifestFor(cfg: Pick<MonthConfig, "name" | "code">) {
  const newArt = z.strictObject({
    mediaId: z.string().regex(new RegExp(`^MED2-${cfg.code}-ART-[A-Z0-9-]{2,60}$`)),
    version: z.literal(1),
    altFr: z.string().min(3).max(200),
    brief: z.string().min(10).max(1200),
    aspect: z.enum(["square", "wide"]),
    production: z.enum(["ai_generation", "local_geometric", "local_composite", "local_typographic"]),
    status: z.enum(["requested", "generated_candidate", "rejected"]),
  });
  return z.strictObject({
    schema: z.literal(`teka-v2-${cfg.name}-illustration-requests/1`),
    batch: z.string().min(1),
    styleReferences: z.array(z.string()).min(1),
    requests: z.array(newArt),
  });
}

/* ------------------------------------------------------------------ matrix */

const kindsOf = (r: CoverageRow) => r.mechanic.split("+").filter(Boolean);
const slotOf = (r: { date: string; grade: string }) => `${r.date}/${r.grade}`;
const objectiveList = (r: CoverageRow) => r.objective_ids.split(/[ ,;]+/).filter(Boolean);
const ENRICHMENT_FAMILIES = ["shapes", "colours", "logical_sequence", "illustrated_story", "sound_awareness", "none"];
const ENRICHMENT_MODES = ["optional", "guided", "none"];

type Objective = PilotAuthoringContext["objectives"][number];

export function monthDates(cfg: MonthConfig, ctx: PilotAuthoringContext): string[] {
  return expandCalendar(ctx.calendar)
    .days.filter((d) => d.eligible && d.date.startsWith(`${cfg.month}-`))
    .map((d) => d.date);
}

/** True when the objective is scheduled in the month in some role (introduce, practice, consolidate, revise). */
function scheduledIn(o: Objective, month: string): boolean {
  return Object.values(o.progression as Record<string, string | null | undefined>).some((m) => m === month);
}

function matrixIssues(cfg: MonthConfig, rows: readonly CoverageRow[], ctx: PilotAuthoringContext, issues: string[]): Map<string, number> {
  const M = cfg.month;
  const dates = monthDates(cfg, ctx);
  if (dates.length !== cfg.eligibleDates) issues.push(`calendar:eligible_${cfg.name}_dates:${dates.length}`);
  const batchOf = new Map<string, number>();
  let from = 0;
  cfg.batchDates.forEach((n, i) => {
    for (const d of dates.slice(from, from + n)) batchOf.set(d, i + 1);
    from += n;
  });
  const indexOf = new Map(dates.map((d, i) => [d, i + 1]));

  const expected = new Set(dates.flatMap((date) => GRADES.map((grade) => slotOf({ date, grade }))));
  for (const s of duplicatesOf(rows.map(slotOf))) issues.push(`matrix:duplicate_slot:${s}`);
  const present = new Set(rows.map(slotOf));
  for (const s of expected) if (!present.has(s)) issues.push(`matrix:missing_slot:${s}`);

  const objectives = new Map(ctx.objectives.map((o) => [o.id, o]));
  const assigned = new Set<string>();
  for (const r of rows) {
    const at = (s: string) => issues.push(`matrix:${slotOf(r)}:${s}`);
    if (!r.date.startsWith(`${M}-`)) at(`not_${cfg.name}`);
    else if (!expected.has(slotOf(r))) at("unexpected_slot");
    else if (r.batch !== String(batchOf.get(r.date))) at(`wrong_batch:${r.batch}`);
    const kinds = kindsOf(r);
    if (kinds.length === 0) at("no_mechanic");
    for (const k of kinds) if (!KIND_SET.has(k)) at(`unknown_kind:${k}`);
    for (const k of duplicatesOf(kinds)) at(`duplicate_kind:${k}`);
    if (r.approval_status !== "planned") at(`approval_status_claim:${r.approval_status}`);

    const ids = objectiveList(r);
    if (ids.length === 0) at("no_objective");
    for (const d of duplicatesOf(ids)) at(`duplicate_objective:${d}`);
    let guided = 0;
    let scored = 0;
    for (const id of ids) {
      assigned.add(`${r.grade}:${id}`);
      const o = objectives.get(id);
      if (!o) {
        at(`unknown_objective:${id}`);
        continue;
      }
      if (o.grade !== r.grade) at(`objective_other_grade:${id}`);
      if (!scheduledIn(o, M)) at(`objective_not_scheduled_in_${cfg.name}:${id}`);
      if (o.evidence.mode === "X") at(`off_screen_objective:${id}`);
      if (o.evidence.mode === "P") guided += 1;
      else scored += 1;
    }
    if (guided > 0 && !kinds.includes("guided_practice")) at("p_objective_without_guided_practice");
    if (guided === 0 && kinds.includes("guided_practice")) at("guided_practice_without_p_objective");
    if (scored > 0 && kinds.every((k) => k === "guided_practice")) at("o_objective_without_scored_kind");
    if (scored === 0 && kinds.some((k) => k !== "guided_practice")) at("scored_kind_without_o_objective");

    if (!ENRICHMENT_FAMILIES.includes(r.enrichment_family)) at("unknown_enrichment_family");
    if (!ENRICHMENT_MODES.includes(r.enrichment_mode)) at("unknown_enrichment_mode");
    const none = [r.enrichment_family, r.enrichment_mode, r.enrichment_context].map((v) => v === "none");
    if (new Set(none).size !== 1) at("enrichment_partially_none");
  }
  // Every month objective a screen can serve (O or P) is assigned at least once per grade.
  for (const o of ctx.objectives) {
    if (GRADES.some((g) => g === o.grade) && scheduledIn(o, M) && o.evidence.mode !== "X" && !assigned.has(`${o.grade}:${o.id}`)) {
      issues.push(`matrix:${cfg.name}_objective_unassigned:${o.id}`);
    }
  }
  return indexOf;
}

/* ------------------------------------------------------------------ lessons */

type RequestDoc = z.output<typeof pilotMediaRequests>;
type Activity = PilotVersionCandidate["lesson"]["activities"][number];

const refKey = (r: { mediaId: string; version: number }) => `${r.mediaId}@${r.version}`;

/** Illustrations an activity SCORES as correct: listen choice, sort placements, ordered items, answer groups. */
function scoredIllustrations(a: Activity): string[] {
  switch (a.kind) {
    case "listen_and_choose":
      return a.params.choices.filter((c) => c.key === a.params.correctKey).map((c) => refKey(c.illustration));
    case "order_sequence":
      return a.params.items.map((i) => refKey(i.illustration));
    case "compare_quantities": {
      const qs = a.params.groups.map((g) => g.quantity);
      const pick = a.params.target === "most" ? Math.max(...qs) : Math.min(...qs);
      return a.params.groups.filter((g) => g.quantity === pick).map((g) => refKey(g.illustration));
    }
    case "match_equal_sets":
      return a.params.groups.filter((g) => g.quantity === a.params.model.quantity).map((g) => refKey(g.illustration));
    default:
      return [];
  }
}

/** Automated parts of the educator rubric (docs/v2-phase05/educator-corrections.md). Not a review. */
export function rubricIssues(activities: readonly Activity[]): string[] {
  const out: string[] = [];
  activities.forEach((a, i) => {
    const intro = refKey(a.introIllustration);
    for (const later of activities.slice(i)) {
      if (scoredIllustrations(later).includes(intro)) out.push(`demo_shows_scored_answer:${a.key}->${later.key}`);
    }
  });
  const firsts = activities.filter((a) => a.kind === "listen_and_choose" && a.params.choices[0]!.key === a.params.correctKey).length;
  const listens = activities.filter((a) => a.kind === "listen_and_choose").length;
  if (listens >= 2 && firsts === listens) out.push("answer_always_first");
  const positions = activities.flatMap((a) => (a.kind === "listen_and_choose" ? [a.params.choices.findIndex((c) => c.key === a.params.correctKey)] : []));
  if (positions.length >= 3 && new Set(positions).size === 1) out.push("answer_position_never_varies");
  return out;
}

type LooseRef = { mediaId: string; version: number };
type LooseOption = { key: string; illustration: LooseRef; groupKey?: string; quantity?: number; count?: number };
type LooseActivity = { kind: string; params: Record<string, unknown> };

/**
 * Identity of a SCORED item set, independent of order, labels and wording: the kind, the pictures offered and what
 * counts as right. Two activities with the same signature ask the child the same question on the same pictures.
 * Guided practice is never scored and has no signature.
 */
export function scoredItemSignature(a: LooseActivity): string | null {
  const p = a.params;
  const opts = (k: string) => ((p[k] as LooseOption[] | undefined) ?? []).map((o) => ({ ...o, ref: refKey(o.illustration) }));
  const sorted = (xs: string[]) => [...xs].sort().join(",");
  switch (a.kind) {
    case "listen_and_choose": {
      const cs = opts("choices");
      return `L|${sorted(cs.map((c) => c.ref))}|${cs.find((c) => c.key === p.correctKey)?.ref ?? "?"}`;
    }
    case "sort_by_group": {
      const gs = new Map(opts("groups").map((g) => [g.key, g.ref]));
      return `S|${sorted(opts("items").map((i) => `${i.ref}>${gs.get(i.groupKey ?? "") ?? "?"}`))}`;
    }
    case "compare_quantities":
      return `C|${String(p.target)}|${sorted(opts("groups").map((g) => `${g.ref}x${g.quantity ?? "?"}`))}`;
    case "order_sequence":
      return `O|${opts("items").map((i) => i.ref).join(",")}`;
    case "build_collection": {
      const t = (p.token as { illustration: LooseRef } | undefined)?.illustration;
      return `B|${t ? refKey(t) : "?"}|${sorted(opts("targets").map((x) => `${x.ref}x${x.count ?? "?"}`))}|${p.model ? "model" : "-"}`;
    }
    case "match_equal_sets": {
      const m = p.model as LooseOption | undefined;
      return `M|${m ? `${refKey(m.illustration)}x${m.quantity}` : "?"}|${sorted(opts("groups").map((g) => `${g.ref}x${g.quantity ?? "?"}`))}`;
    }
    default:
      return null;
  }
}

const SHAPE_COLOURS = new Set(["RED", "GREEN", "BLUE", "YELLOW", "ORANGE", "PURPLE", "BROWN"]);
const LAYOUT_WORDS = new Set(["COMPACT", "SPREAD", "TURNED", "SIDE", "SMALL", "BIG", "NEW", "ITEM"]);

/**
 * A picture id without what does not change the question: the month or batch prefix, the layout or size words, and the
 * colour of a flat shape or a ribbon (never the colour word of a fruit, e.g. ORANGE in COLL-ORANGE-3). Version dropped.
 */
export function looseRef(mediaId: string): string {
  const n = mediaId.replace(/^MED2-[A-Z0-9]+-(?:ART-)?/, "").replace(/^B\d-(?:PS|MS|GS)-/, "");
  const parts = n.split("-");
  const coloured = parts[0] === "SHAPE" || parts[0]!.startsWith("RIBBON");
  return parts.filter((w) => !LAYOUT_WORDS.has(w) && !(coloured && SHAPE_COLOURS.has(w))).join("-");
}

function loosened(a: LooseActivity): LooseActivity {
  const walk = (v: unknown): unknown => {
    if (Array.isArray(v)) return v.map(walk);
    if (v && typeof v === "object") {
      const o = v as Record<string, unknown>;
      if (typeof o.mediaId === "string" && typeof o.version === "number") return { mediaId: looseRef(o.mediaId), version: 0 };
      return Object.fromEntries(Object.entries(o).map(([k, x]) => [k, walk(x)]));
    }
    return v;
  };
  return { kind: a.kind, params: walk(a.params) as Record<string, unknown> };
}

/**
 * scoredItemSignature on loosened pictures. Null when loosening makes two offered pictures of one item identical (e.g. a
 * big and a small ball offered together): the item is then about that difference and only the exact rule applies.
 */
export function nearItemSignature(a: LooseActivity): string | null {
  const offered = (a.kind === "listen_and_choose" ? a.params.choices : a.kind === "compare_quantities" || a.kind === "match_equal_sets" ? a.params.groups : null) as
    | LooseOption[]
    | null;
  if (offered) {
    const keys = offered.map((o) => `${looseRef(o.illustration.mediaId)}x${o.quantity ?? ""}`);
    if (new Set(keys).size < keys.length) return null;
  }
  const s = scoredItemSignature(loosened(a));
  return s === null ? null : `~${s}`;
}

/** Content words of a prompt (4+ letters, lower case), to tell the same question from another one on the same pictures. */
export function promptWords(text: string): Set<string> {
  return new Set((text.toLowerCase().match(/[a-zàâäçéèêëîïôöùûüÿœæ]{4,}/g) ?? []).filter((w) => w !== "touche"));
}

/** A listen-and-choose item as loosened answer + loosened choice set + prompt words, for the "one distractor swapped" rule. */
type ChoiceSet = { answer: string; refs: Set<string>; words: Set<string>; objective: string; where: string };
type Authored = LooseActivity & { promptFr?: string; objectiveId?: string };
function choiceSetOf(a: Authored, where: string): ChoiceSet | null {
  if (a.kind !== "listen_and_choose") return null;
  const cs = (a.params.choices as LooseOption[] | undefined) ?? [];
  const answer = cs.find((c) => c.key === a.params.correctKey);
  if (!answer || cs.length < 2) return null;
  const refs = new Set(cs.map((c) => looseRef(c.illustration.mediaId)));
  return { answer: looseRef(answer.illustration.mediaId), refs, words: promptWords(a.promptFr ?? ""), objective: a.objectiveId ?? "", where };
}

/**
 * The same question again with one distractor swapped: same loosened answer, at most one loosened choice different
 * (3–4 choices), and the same intent: a prompt sharing at least 60 % of its content words (of the shorter prompt) OR
 * the same objective. Familiar pictures (animals, portraits, body parts) answer many different questions; the prompt
 * and objective tests keep those apart, while a reworded prompt on the same objective and pictures is still caught.
 */
export function choiceOverlap(a: Authored, earlier: readonly ChoiceSet[]): string | null {
  const mine = choiceSetOf(a, "");
  if (!mine) return null;
  for (const e of earlier) {
    // two choices: the same two pictures again is the same item, whichever of the two is now the answer
    if (mine.refs.size === 2 || e.refs.size === 2) {
      if (mine.refs.size === e.refs.size && [...mine.refs].every((r) => e.refs.has(r))) return e.where;
      continue;
    }
    if (e.answer !== mine.answer) continue;
    const shared = [...mine.refs].filter((r) => e.refs.has(r)).length;
    if (shared < Math.max(mine.refs.size, e.refs.size) - 1) continue;
    const common = [...mine.words].filter((w) => e.words.has(w)).length;
    if (common >= 0.6 * Math.max(1, Math.min(mine.words.size, e.words.size))) return e.where;
    // Story questions are about a different story each month: there only the prompt test applies.
    if (mine.objective !== "" && mine.objective === e.objective && !/^LAN\.STORY\./.test(mine.objective)) return e.where;
  }
  return null;
}

/** A sort_by_group item as its item → group pairs (group known by loosened picture and by key) for the sort-repeat rule. */
type SortSet = { pairs: Set<string>; size: number; where: string };
function sortSetOf(a: LooseActivity, where: string): SortSet | null {
  if (a.kind !== "sort_by_group") return null;
  const groups = new Map(((a.params.groups as LooseOption[] | undefined) ?? []).map((g) => [g.key, looseRef(g.illustration.mediaId)]));
  const items = (a.params.items as LooseOption[] | undefined) ?? [];
  if (items.length < 3) return null;
  const pairs = new Set<string>();
  for (const i of items) {
    const ref = looseRef(i.illustration.mediaId);
    pairs.add(`${ref}>k:${i.groupKey ?? "?"}`);
    pairs.add(`${ref}>g:${groups.get(i.groupKey ?? "") ?? "?"}`);
  }
  return { pairs, size: items.length, where };
}

/**
 * The same sort again with up to two items changed: at least two items sorted to the same group (same loosened item
 * picture; group recognised by its key or its loosened picture) and no more than two items new.
 */
export function sortOverlap(a: LooseActivity, earlier: readonly SortSet[]): string | null {
  const mine = sortSetOf(a, "");
  if (!mine) return null;
  const items = (a.params.items as LooseOption[]).map((i) => looseRef(i.illustration.mediaId));
  for (const e of earlier) {
    const shared = new Set(
      [...mine.pairs].filter((p) => e.pairs.has(p)).map((p) => p.slice(0, p.indexOf(">"))),
    ).size;
    if (shared >= 2 && Math.max(items.length, e.size) - shared <= 2) return e.where;
  }
  return null;
}

/**
 * Answer positions of the choosing items (listen_and_choose, compare_quantities, match_equal_sets) of one
 * grade-month, per number of options. With at least 6 items of a size every position must hold between 0.5/n and
 * 1.6/n of the answers (2 options: 35 %–65 %); with 2–5 items, no position may hold more than ceil(count/n)+1.
 */
export function answerPositionIssues(grade: string, positions: ReadonlyArray<{ n: number; at: number }>): string[] {
  const out: string[] = [];
  for (const n of [2, 3, 4, 5]) {
    const xs = positions.filter((p) => p.n === n);
    if (xs.length < 2) continue;
    for (let at = 0; at < n; at++) {
      const hits = xs.filter((p) => p.at === at).length;
      const share = hits / xs.length;
      const [lo, hi] = n === 2 ? [0.35, 0.65] : [0.5 / n, 1.6 / n];
      const bad = xs.length >= 6 ? share < lo || share > hi : hits > Math.ceil(xs.length / n) + 1;
      if (bad) out.push(`${grade}:answer_position_unbalanced:${n}_choices:position_${at + 1}:${Math.round(share * 100)}%`);
    }
  }
  return out;
}

/** Index of the right option of a choosing item, with its option count; null for other kinds or an unclear answer. */
export function answerPosition(a: LooseActivity): { n: number; at: number } | null {
  const opts = (a.params.choices ?? a.params.groups) as Array<{ key: string; quantity?: number }> | undefined;
  if (!opts || opts.length < 2) return null;
  let at = -1;
  if (a.kind === "listen_and_choose") at = opts.findIndex((c) => c.key === a.params.correctKey);
  else if (a.kind === "compare_quantities") {
    const qs = opts.map((g) => g.quantity ?? 0);
    const best = a.params.target === "fewest" ? Math.min(...qs) : Math.max(...qs);
    if (qs.filter((q) => q === best).length === 1) at = qs.indexOf(best);
  } else if (a.kind === "match_equal_sets") {
    const want = (a.params.model as { quantity?: number } | undefined)?.quantity;
    const ok = opts.map((g, i) => (g.quantity === want ? i : -1)).filter((i) => i >= 0);
    if (ok.length === 1) at = ok[0]!;
  }
  return at >= 0 ? { n: opts.length, at } : null;
}

/** Two choosing items in a row inside one lesson with the answer at the same position (any option count). */
export function positionRunIssues(activities: readonly LooseActivity[]): string[] {
  const out: string[] = [];
  let prev: { key: string; at: number } | null = null;
  for (const a of activities) {
    const p = answerPosition(a);
    if (!p) continue;
    if (prev && prev.at === p.at) out.push(`answer_position_repeated_in_a_row:${prev.key}:${(a as { key?: string }).key ?? "?"}`);
    prev = { key: (a as { key?: string }).key ?? "?", at: p.at };
  }
  return out;
}

const ORDINALS = ["premi", "deuxi", "troisi", "quatri", "cinqui", "sixi", "septi", "huiti", "neuvi", "dixi"];
/** Size or length scales a child can read as an order (smallest first). */
const SCALES = [
  ["court", "moyen", "long"],
  ["petit", "moyen", "grand"],
  ["léger", "moyen", "lourd"],
  ["mince", "moyen", "gros"],
];

/**
 * The rank a label prints, or null when it prints none: an ordinal word, a size word of one scale, or a final single
 * letter or number (« ruban C », « bande B », « carte 10 »: the prefix is ignored, numbers compare as numbers).
 */
export function labelRank(label: string): number | null {
  const l = label.toLowerCase().trim();
  const o = ORDINALS.findIndex((w) => l.includes(w));
  if (o >= 0) return o;
  const words = l.split(/[\s’']+/);
  for (const scale of SCALES) {
    for (let i = scale.length - 1; i >= 0; i--) if (words.some((w) => w.replace(/e?s?$/, "") === scale[i]!.replace(/e?s?$/, ""))) return 100 + i;
  }
  const last = words[words.length - 1] ?? "";
  if (/^\d+$/.test(last)) return 1000 + Number(last);
  if (/^[a-z]$/.test(last)) return 1000 + last.charCodeAt(0);
  return null;
}

function inversions(xs: readonly number[]): number {
  let n = 0;
  for (let i = 0; i < xs.length; i++) for (let j = i + 1; j < xs.length; j++) if (xs[i]! > xs[j]!) n++;
  return n;
}

/**
 * An order_sequence whose printed ranks (letters, numbers, ordinals, size words) give the answer order or its reverse,
 * or (4 items or more) come within one swap of it. Name labels (« l’œuf », « le poussin ») print no rank.
 */
export function labelOrderIssue(a: LooseActivity): string | null {
  if (a.kind !== "order_sequence") return null;
  const items = (a.params.items as Array<{ key: string; labelFr?: string }> | undefined) ?? [];
  if (items.length < 3) return null;
  const ranks = items.map((i) => (i.labelFr ? labelRank(i.labelFr) : null));
  if (ranks.some((r) => r === null) || new Set(ranks).size < ranks.length) return null;
  const inv = inversions(ranks as number[]);
  const max = (items.length * (items.length - 1)) / 2;
  const slack = items.length >= 4 ? 1 : 0;
  if (inv <= slack || inv >= max - slack) return "labels_sort_into_answer_order";
  return null;
}

/** Titles and scored item sets of earlier months, keyed for the "no duplicate lesson" rule. */
export type OtherMonths = { titles: Map<string, string>; items: Map<string, string>; near: Map<string, string>; choiceSets: ChoiceSet[]; sortSets: SortSet[] };

export function otherMonthsFrom(files: ReadonlyMap<string, string>): OtherMonths {
  const titles = new Map<string, string>();
  const items = new Map<string, string>();
  const near = new Map<string, string>();
  const choiceSets: ChoiceSet[] = [];
  const sortSets: SortSet[] = [];
  for (const [name, text] of files) {
    let doc: { fixture?: { lesson?: unknown }; lesson?: unknown };
    try {
      doc = JSON.parse(text) as typeof doc;
    } catch {
      continue;
    }
    const lesson = (doc.fixture?.lesson ?? doc.lesson) as { titleFr?: string; activities?: LooseActivity[] } | undefined;
    if (!lesson?.titleFr || !Array.isArray(lesson.activities)) continue;
    if (!titles.has(lesson.titleFr)) titles.set(lesson.titleFr, name);
    for (const a of lesson.activities) {
      const s = scoredItemSignature(a);
      if (s && !items.has(s)) items.set(s, name);
      const n = nearItemSignature(a);
      if (n && !near.has(n)) near.set(n, name);
      const c = choiceSetOf(a, name);
      if (c) choiceSets.push(c);
      const t = sortSetOf(a, name);
      if (t) sortSets.push(t);
    }
  }
  return { titles, items, near, choiceSets, sortSets };
}

export type LibraryEntry = { mediaId: string; version: number; altFr: string };

function checkCandidate(
  cfg: MonthConfig,
  text: string,
  row: CoverageRow,
  index: number,
  ctx: PilotAuthoringContext,
  library: ReadonlyMap<string, LibraryEntry>,
  newArt: ReadonlyMap<string, { altFr: string }>,
): { issues: string[]; lessonId: string | null; media: RequestDoc | null; lesson: PilotVersionCandidate["lesson"] | null } {
  const bad = (issues: string[]) => ({ issues, lessonId: null, media: null, lesson: null });
  let json: unknown;
  try {
    json = JSON.parse(text) as unknown;
  } catch {
    return bad(["invalid_json"]);
  }
  const parsed = monthCandidate.safeParse(json);
  if (!parsed.success) return bad(parsed.error.issues.map((i) => `candidate:${i.path.map(String).join(".") || "(root)"}:${i.message}`));
  const c = parsed.data;
  const issues: string[] = [];
  if (c.fixture.fixture !== PILOT_FIXTURE_SCHEMA) issues.push("fixture_schema");
  const wantId = `LSN2-${row.grade}-${cfg.month.slice(5)}${String(index).padStart(2, "0")}`;
  if (c.lessonId !== wantId) issues.push(`lesson_id_expected:${wantId}`);
  if (c.version !== 1) issues.push("version_must_be_1");
  for (const r of c.media.requests) {
    if (r.grades.length !== 1 || r.grades[0] !== row.grade) issues.push(`media_request_grades_not_exact:${refKey(r)}`);
    if (r.kind === "illustration") {
      const lib = library.get(refKey(r));
      const fresh = newArt.get(refKey(r));
      if (!lib && !fresh) issues.push(`illustration_neither_library_nor_new_request:${refKey(r)}`);
      else if ((lib ?? fresh)!.altFr !== r.altFr) issues.push(`illustration_alt_differs_from_source:${refKey(r)}`);
    }
    if (r.kind === "audio" && !r.mediaId.startsWith(`MED2-${cfg.code}-V-${row.grade}-`)) issues.push(`audio_id_not_${cfg.name}_grade:${r.mediaId}`);
  }

  const source = `content/v2/pilot/${cfg.name}-candidate.json`;
  const requests = `content/v2/pilot/${cfg.name}-candidate-media.json`;
  const manifest = {
    schema: PILOT_PACKAGE_SCHEMA,
    releaseId: ctx.release.releaseId,
    contentOrigin: "test_fixture",
    calendar: { id: ctx.calendar.id, version: ctx.calendar.version },
    scope: { grades: [row.grade], month: cfg.month, versionsPerGrade: { min: 1, max: 1 }, kinds: [] },
    mediaRequests: requests,
    mediaIndex: null,
    versions: [{ lessonId: c.lessonId, version: c.version, source }],
  };
  const result = checkPilotPackage(pilotSourcesFromTexts(manifest, { [source]: JSON.stringify(c.fixture), [requests]: JSON.stringify(c.media) }), ctx);
  let lesson: PilotVersionCandidate["lesson"] | null = null;
  if (!result.ok) issues.push(...result.issues);
  else {
    const v = result.candidate.versions[0]!;
    lesson = v.lesson;
    if (v.grade !== row.grade) issues.push(`grade_mismatch:${v.grade}`);
    if (v.plannedDate !== row.date) issues.push(`date_mismatch:${v.plannedDate}`);
    if (v.lesson.titleFr !== row.title) issues.push("title_mismatch");
    if (canonicalJson([...v.lesson.objectiveIds].sort()) !== canonicalJson(objectiveList(row).sort())) issues.push("objectives_mismatch");
    const kinds = kindsOf(row);
    for (const a of v.lesson.activities) if (!kinds.includes(a.kind)) issues.push(`kind_not_in_matrix:${a.key}:${a.kind}`);
    for (const k of kinds) if (!v.lesson.activities.some((a) => a.kind === k)) issues.push(`matrix_kind_unused:${k}`);
    for (const id of v.lesson.objectiveIds) if (!v.lesson.activities.some((a) => a.objectiveId === id)) issues.push(`objective_without_activity:${id}`);
    if (v.lesson.activities.length < 2) issues.push("fewer_than_two_activities");
    issues.push(...rubricIssues(v.lesson.activities));
  }
  return { issues, lessonId: c.lessonId, media: c.media, lesson };
}

/* ------------------------------------------------------------------ validation */

export type MonthMode = { kind: "matrix" } | { kind: "batch"; batch: number } | { kind: "full" };
export type SlotStatus = "authored_valid" | "invalid" | "missing_required" | "missing_not_required" | "not_checked";
export type MonthInput = {
  coverage: string;
  ctx: PilotAuthoringContext;
  library: string;
  newArt: string | null;
  /** Earlier months' new-art manifests (raw JSON text) whose pictures may be reused. */
  reusedArt?: readonly string[];
  /** Earlier months' lesson files, "<month dir>/<date>/<grade>.json" → text; absent = no cross-month check. */
  otherMonths?: ReadonlyMap<string, string>;
  /** Every entry under the month folder, keyed "<date>/<grade>.json"; null = not a readable regular file. */
  files: ReadonlyMap<string, string | null>;
};
export type MonthReport = {
  ok: boolean;
  mode: MonthMode;
  rows: number;
  slots: { slot: string; batch: string; status: SlotStatus }[];
  counts: Record<SlotStatus, number>;
  newIllustrationsUsed: string[];
  issues: string[];
  release: "none";
};

export function parseLibrary(text: string, issues: string[]): Map<string, LibraryEntry> {
  const out = new Map<string, LibraryEntry>();
  const lines = text.replace(/\r\n/g, "\n").replace(/\n+$/, "").split("\n");
  if (lines[0] !== "mediaId\tversion\tsha256\taltFr") {
    issues.push("library:header_mismatch");
    return out;
  }
  for (const line of lines.slice(1)) {
    const [mediaId, version, sha, altFr] = line.split("\t");
    if (!mediaId || !version || !/^[0-9a-f]{64}$/.test(sha ?? "") || !altFr) {
      issues.push(`library:malformed:${mediaId ?? "?"}`);
      continue;
    }
    out.set(`${mediaId}@${version}`, { mediaId, version: Number(version), altFr });
  }
  return out;
}

/** Which month a reused manifest belongs to, from its schema literal (teka-v2-<name>-illustration-requests/1). */
function reusedManifestConfig(text: string): MonthConfig | null {
  const schema = (JSON.parse(text) as { schema?: unknown }).schema;
  const m = typeof schema === "string" ? /^teka-v2-([a-z]+)-illustration-requests\/1$/.exec(schema) : null;
  return m && m[1]! in MONTHS ? MONTHS[m[1] as MonthName] : null;
}

export function validateMonth(cfg: MonthConfig, input: MonthInput, mode: MonthMode): MonthReport {
  const issues: string[] = [];
  const rows = parseCoverage(input.coverage, issues);
  const indexOf = matrixIssues(cfg, rows, input.ctx, issues);
  const library = parseLibrary(input.library, issues);
  const newArt = new Map<string, { altFr: string }>();
  const own = new Set<string>();
  for (const text of input.reusedArt ?? []) {
    const from = reusedManifestConfig(text);
    const parsed = from ? newArtManifestFor(from).safeParse(JSON.parse(text)) : null;
    if (!parsed?.success) {
      issues.push("reused_art:unreadable_manifest");
      continue;
    }
    for (const r of parsed.data.requests) if (r.status !== "rejected") newArt.set(`${r.mediaId}@${r.version}`, { altFr: r.altFr });
  }
  if (input.newArt !== null) {
    const parsed = newArtManifestFor(cfg).safeParse(JSON.parse(input.newArt));
    if (!parsed.success) issues.push(...parsed.error.issues.map((i) => `new_art:${i.path.join(".")}:${i.message}`));
    else {
      for (const d of duplicatesOf(parsed.data.requests.map((r) => r.mediaId))) issues.push(`new_art:duplicate:${d}`);
      for (const r of parsed.data.requests) {
        if (library.has(`${r.mediaId}@${r.version}`)) issues.push(`new_art:already_in_library:${r.mediaId}`);
        if (r.status !== "rejected") {
          newArt.set(`${r.mediaId}@${r.version}`, { altFr: r.altFr });
          own.add(`${r.mediaId}@${r.version}`);
        }
      }
    }
  }
  const other = input.otherMonths ? otherMonthsFrom(input.otherMonths) : null;
  const status = new Map<string, SlotStatus>();
  const lessonIds: string[] = [];
  const mediaSeen = new Map<string, string>();
  const newUsed = new Set<string>();
  const titlesHere = new Map<string, string>();
  const itemsHere = new Map<string, string>();
  const nearHere = new Map<string, string>();
  const positionsByGrade = new Map<string, Array<{ n: number; at: number }>>();
  const setsHere = new Map<string, { choiceSets: ChoiceSet[]; sortSets: SortSet[] }>();

  const rowBySlot = new Map(rows.map((r) => [slotOf(r), r]));
  if (mode.kind !== "matrix") {
    for (const name of [...input.files.keys()].sort()) {
      if (name === "illustration-requests.json") continue;
      const m = /^(\d{4}-\d{2}-\d{2})\/(PS|MS|GS)\.json$/.exec(name);
      const slot = m ? `${m[1]}/${m[2]}` : "";
      const row = rowBySlot.get(slot);
      if (!row) {
        issues.push(`orphan:${name}`);
        continue;
      }
      const text = input.files.get(name);
      const r =
        typeof text === "string"
          ? checkCandidate(cfg, text, row, indexOf.get(row.date) ?? 0, input.ctx, library, newArt)
          : { issues: ["not_a_readable_regular_file"], lessonId: null, media: null, lesson: null };
      if (r.lessonId) lessonIds.push(r.lessonId);
      if (r.media) {
        for (const q of r.media.requests) {
          const key = refKey(q);
          if (own.has(key)) newUsed.add(key);
          const asset = canonicalJson({ ...q, grades: undefined, usedBy: undefined, contentDetail: undefined });
          if ((mediaSeen.get(key) ?? asset) !== asset) issues.push(`${slot}:media_definition_conflict:${key}`);
          else mediaSeen.set(key, asset);
        }
      }
      if (other && r.lesson) {
        const t = r.lesson.titleFr;
        if (other.titles.has(t)) r.issues.push(`title_used_in_other_month:${other.titles.get(t)}`);
        if (titlesHere.has(t)) r.issues.push(`title_used_in_this_month:${titlesHere.get(t)}`);
        titlesHere.set(t, slot);
        for (const a of r.lesson.activities) {
          const s = scoredItemSignature(a);
          if (!s) continue;
          if (other.items.has(s)) r.issues.push(`scored_item_set_used_in_other_month:${a.key}:${other.items.get(s)}`);
          const exactRepeat = itemsHere.has(s);
          if (exactRepeat) r.issues.push(`scored_item_set_repeated:${a.key}:${itemsHere.get(s)}`);
          itemsHere.set(s, `${slot}:${a.key}`);
          if (!cfg.nearDuplicates) continue;
          const n = nearItemSignature(a);
          if (n && !other.items.has(s) && other.near.has(n)) r.issues.push(`scored_item_near_duplicate_of_other_month:${a.key}:${other.near.get(n)}`);
          if (n && !exactRepeat && nearHere.has(n)) r.issues.push(`scored_item_near_duplicate_repeated:${a.key}:${nearHere.get(n)}`);
          if (n) nearHere.set(n, `${slot}:${a.key}`);
          const o = other.items.has(s) || (n && other.near.has(n)) ? null : choiceOverlap(a, other.choiceSets);
          if (o) r.issues.push(`scored_item_one_choice_from_other_month:${a.key}:${o}`);
          const so = other.items.has(s) || (n && other.near.has(n)) ? null : sortOverlap(a, other.sortSets);
          if (so) r.issues.push(`scored_sort_two_items_from_other_month:${a.key}:${so}`);
          // inside the month: the same grade on an earlier date (exact and near repeats are reported above)
          const mineHere = (setsHere.get(row.grade) ?? setsHere.set(row.grade, { choiceSets: [], sortSets: [] }).get(row.grade)!);
          if (!exactRepeat) {
            const earlierHere = (xs: Array<{ where: string }>) => xs.filter((x) => !x.where.startsWith(`${slot}:`));
            const oh = choiceOverlap(a, earlierHere(mineHere.choiceSets) as ChoiceSet[]);
            if (oh) r.issues.push(`scored_item_one_choice_repeated_in_month:${a.key}:${oh}`);
            const sh = sortOverlap(a, earlierHere(mineHere.sortSets) as SortSet[]);
            if (sh) r.issues.push(`scored_sort_two_items_repeated_in_month:${a.key}:${sh}`);
          }
          const c = choiceSetOf(a, `${slot}:${a.key}`);
          if (c) mineHere.choiceSets.push(c);
          const t = sortSetOf(a, `${slot}:${a.key}`);
          if (t) mineHere.sortSets.push(t);
        }
      }
      if (cfg.structuralCues && r.lesson) {
        for (const a of r.lesson.activities) {
          const l = labelOrderIssue(a);
          if (l) r.issues.push(`${l}:${a.key}`);
          const p = answerPosition(a);
          if (p) (positionsByGrade.get(row.grade) ?? positionsByGrade.set(row.grade, []).get(row.grade)!).push(p);
        }
        r.issues.push(...positionRunIssues(r.lesson.activities));
      }
      issues.push(...r.issues.map((i) => `${slot}:${i}`));
      status.set(slot, r.issues.length === 0 ? "authored_valid" : "invalid");
    }
  }
  for (const id of duplicatesOf(lessonIds)) issues.push(`duplicate_lesson_id:${id}`);
  if (cfg.structuralCues && mode.kind === "full") for (const [g, ps] of [...positionsByGrade].sort()) issues.push(...answerPositionIssues(g, ps));

  const slots = rows.map((r) => {
    const slot = slotOf(r);
    let s = status.get(slot);
    if (!s) {
      if (mode.kind === "matrix") s = "not_checked";
      else if (mode.kind === "full" || r.batch === String(mode.batch)) {
        s = "missing_required";
        issues.push(`missing:${slot}`);
      } else s = "missing_not_required";
    }
    return { slot, batch: r.batch, status: s };
  });
  const counts: Record<SlotStatus, number> = { authored_valid: 0, invalid: 0, missing_required: 0, missing_not_required: 0, not_checked: 0 };
  for (const s of slots) counts[s.status] += 1;
  return { ok: issues.length === 0, mode, rows: rows.length, slots, counts, newIllustrationsUsed: [...newUsed].sort(), issues, release: "none" };
}

/* ------------------------------------------------------------------ files and CLI */

function readText(full: string): string | null {
  const st = lstatSync(full);
  if (!st.isFile() || st.size > PILOT_MAX_FILE_BYTES) return null;
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(readFileSync(full));
  } catch {
    return null;
  }
}

export function readMonthFiles(cfg: Pick<MonthConfig, "dir">, root: string): Map<string, string | null> {
  const files = new Map<string, string | null>();
  const base = path.join(root, cfg.dir);
  let top;
  try {
    top = lstatSync(base);
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === "ENOENT") return files;
    throw e;
  }
  if (!top.isDirectory()) throw new Error(`${cfg.dir} is not a directory`);
  for (const d of readdirSync(base, { withFileTypes: true })) {
    if (d.isFile() && d.name === "illustration-requests.json") files.set(d.name, null);
    else if (!d.isDirectory()) files.set(d.name, null);
    else for (const name of readdirSync(path.join(base, d.name))) files.set(`${d.name}/${name}`, readText(path.join(base, d.name, name)));
  }
  return files;
}

function readOtherMonths(cfg: MonthConfig, root: string): Map<string, string> | undefined {
  if (cfg.otherMonths.length === 0) return undefined;
  const out = new Map<string, string>();
  for (const dir of cfg.otherMonths) {
    for (const [name, text] of readMonthFiles({ dir }, root)) if (typeof text === "string" && name.endsWith(".json")) out.set(`${dir}/${name}`, text);
  }
  return out;
}

export function loadMonthInput(cfg: MonthConfig, root: string): MonthInput {
  let newArt: string | null = null;
  try {
    newArt = readFileSync(path.join(root, cfg.newArt), "utf8");
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code !== "ENOENT") throw e;
  }
  const input: MonthInput = {
    coverage: readFileSync(path.join(root, cfg.coverage), "utf8"),
    ctx: pilotContextFromFoundations(loadFoundations(root)),
    library: readFileSync(path.join(root, cfg.library), "utf8"),
    newArt,
    files: readMonthFiles(cfg, root),
  };
  if (cfg.reusedArt.length > 0) input.reusedArt = cfg.reusedArt.map((p) => readFileSync(path.join(root, p), "utf8"));
  const otherMonths = readOtherMonths(cfg, root);
  if (otherMonths) input.otherMonths = otherMonths;
  return input;
}

export function parseModeArgs(argv: readonly string[], usage: string): { mode: MonthMode; json: boolean } {
  const json = argv.includes("--json");
  const [cmd = "matrix", n, ...rest] = argv.filter((a) => a !== "--json");
  if (rest.length === 0) {
    if (cmd === "batch" && n !== undefined && /^[1-5]$/.test(n)) return { mode: { kind: "batch", batch: Number(n) }, json };
    if (n === undefined && (cmd === "matrix" || cmd === "full")) return { mode: { kind: cmd }, json };
  }
  throw new Error(usage);
}

export function parseMonthArgs(argv: readonly string[]): { month: MonthName; mode: MonthMode; json: boolean } {
  const usage = "usage: month.ts <december|october|november|january> [matrix | batch <1-5> | full] [--json]";
  const [month, ...rest] = argv;
  if (month === undefined || !(month in MONTHS)) throw new Error(usage);
  return { month: month as MonthName, ...parseModeArgs(rest, usage) };
}

export const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");

export function runMonthCli(cfg: MonthConfig, mode: MonthMode, json: boolean): number {
  const report = validateMonth(cfg, loadMonthInput(cfg, REPO_ROOT), mode);
  if (json) {
    console.info(JSON.stringify(report, null, 2));
    return report.ok ? 0 : 1;
  }
  const tag = `[v2-${cfg.name}]`;
  const label = mode.kind === "batch" ? `batch ${mode.batch}` : mode.kind;
  console.info(`${tag} ${label}: ${report.ok ? "OK" : "FAILED"}; ${report.rows} rows; release: ${report.release}`);
  for (const [s, n] of Object.entries(report.counts)) console.info(`${tag}   ${s}: ${n}`);
  console.info(`${tag}   new illustrations referenced: ${report.newIllustrationsUsed.length}`);
  for (const i of report.issues) console.error(`  - ${i}`);
  return report.ok ? 0 : 1;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const { month, mode, json } = parseMonthArgs(process.argv.slice(2));
    process.exitCode = runMonthCli(MONTHS[month], mode, json);
  } catch (e: unknown) {
    console.error(`[v2-month] failed: ${e instanceof Error ? e.message : "unknown error"}`);
    process.exitCode = 2;
  }
}

/**
 * TEKA-V2-P03-A pilot PLAYABLE descriptor ("teka-v2-pilot/1"): pure, Zod-validated, bounded.
 *
 * A PilotLesson is the declarative playable content of ONE immutable V2 lesson version. It carries
 * no lesson id or version itself: the parent record that stores it pins (lessonId, version), so the
 * link cannot drift from the descriptor. Changing the shape below is a new schema literal.
 *
 * Pilot mechanics, all selection-only (tap/click; nothing depends on drag). The last four are additive
 * variants of teka-v2-pilot/1 (existing descriptors and hashes are unchanged):
 * - order_sequence:     put 2-5 pictured items in order (offered in an authored, shuffled order).
 * - build_collection:   add identical tokens to 1-5 places until each holds its target count.
 *                       Optionally, one place may be built from a visible model of the same token.
 * - match_equal_sets:   choose, among 2-3 groups, the one with as many things as the model (« autant »).
 * - guided_practice:    pictured steps done with an adult. Acknowledged only, never judged: its
 *                       "correct" result is just the transport acknowledgement that advances the run.
 * - listen_and_choose:  hear a French prompt, choose one of 2-4 illustrated answers.
 * - sort_by_group:      select an item, then select the group it belongs to (2-3 groups, 2-8 items).
 * - compare_quantities: choose, among 2-3 illustrated groups, the one with the most / fewest things.
 *
 * Every activity uses the general renderer: an introduction / demonstration (text + French audio +
 * illustration), a prompt, help, positive feedback and retry feedback, each with French text (the
 * text alternative) AND a pinned French audio clip. Every illustration has a French label here and
 * French alt text in its media record. There is no score, no timer and no attempt limit: strict
 * objects refuse such fields. Results are only "correct" | "retry" | "invalid".
 *
 * Media refs are pinned with the Phase 02 `mediaRef`; resolution (existence, digest, kind, French
 * audio, scope, review) is the caller's job using `pilotMediaUses`. The backend re-validates every
 * answer with `checkPilotAnswer`; the client is never trusted.
 */
import { z } from "zod";
import { duplicatesOf, safeText, slug } from "./common";
import { objectiveId } from "./curriculum";
import { mediaRef, mediaRefKey, type MediaKind, type MediaRef } from "./media";

export const PILOT_SCHEMA = "teka-v2-pilot/1" as const;
export const PILOT_KINDS = [
  "listen_and_choose",
  "sort_by_group",
  "compare_quantities",
  "order_sequence",
  "build_collection",
  "match_equal_sets",
  "guided_practice",
] as const;
export type PilotKind = (typeof PILOT_KINDS)[number];

export const PILOT_MAX_OBJECTIVES = 6;
export const PILOT_MAX_ACTIVITIES = 6;
export const PILOT_MIN_CHOICES = 2;
export const PILOT_MAX_CHOICES = 4;
export const PILOT_MIN_GROUPS = 2;
export const PILOT_MAX_GROUPS = 3;
export const PILOT_MIN_ITEMS = 2;
export const PILOT_MAX_ITEMS = 8;
export const PILOT_MAX_QUANTITY = 10;
export const PILOT_MIN_STEPS = 2;
export const PILOT_MAX_STEPS = 5;
export const PILOT_MAX_TARGETS = 5;
export const PILOT_MAX_SUPPLY = 12;
export const PILOT_MAX_GUIDED_STEPS = 5;
/**
 * How a compare_quantities group is drawn: "compact" (a tight cluster) or "spread" (far apart). Optional; when
 * present the player draws the group with its FIXED anchor layout for that distribution (never a hash), the same
 * item at the same size in every group, so the space a group takes can be set against its count on purpose.
 */
export const PILOT_DISTRIBUTIONS = ["compact", "spread"] as const;
export type PilotDistribution = (typeof PILOT_DISTRIBUTIONS)[number];

/** Stable lower-case kebab key of an activity, choice, group or item. */
export const pilotKey = slug(32);

/** One selectable illustrated thing: a choice, a group or an item. */
const illustratedOption = { key: pilotKey, labelFr: safeText(60), illustration: mediaRef };

type Issue = (path: (string | number)[], message: string) => void;
type IssueSink = { addIssue: (issue: { code: "custom"; path: (string | number)[]; message: string }) => void };
const issuer =
  (ctx: IssueSink): Issue =>
  (path, message) =>
    ctx.addIssue({ code: "custom", path, message });

/** True when `keys` holds exactly the members of `of`, each once. */
function isPermutation(keys: readonly string[], of: readonly string[]): boolean {
  return keys.length === of.length && new Set(keys).size === keys.length && keys.every((k) => of.includes(k));
}

function uniqueOptions(options: readonly { key: string; labelFr: string; illustration: MediaRef }[], at: string, issue: Issue) {
  for (const k of duplicatesOf(options.map((o) => o.key))) issue([at], `duplicate_key:${k}`);
  for (const l of duplicatesOf(options.map((o) => o.labelFr))) issue([at], `duplicate_label:${l}`);
  for (const m of duplicatesOf(options.map((o) => mediaRefKey(o.illustration)))) issue([at], `duplicate_illustration:${m}`);
}

/* ------------------------------------------------------------------ mechanic params */

export const listenAndChoosePilotParams = z
  .strictObject({
    choices: z.array(z.strictObject(illustratedOption)).min(PILOT_MIN_CHOICES).max(PILOT_MAX_CHOICES),
    correctKey: pilotKey,
  })
  .superRefine((p, ctx) => {
    const issue = issuer(ctx);
    uniqueOptions(p.choices, "choices", issue);
    if (!p.choices.some((c) => c.key === p.correctKey)) issue(["correctKey"], "correct_key_not_a_choice");
  });

export const sortByGroupPilotParams = z
  .strictObject({
    groups: z.array(z.strictObject(illustratedOption)).min(PILOT_MIN_GROUPS).max(PILOT_MAX_GROUPS),
    items: z.array(z.strictObject({ ...illustratedOption, groupKey: pilotKey })).min(PILOT_MIN_ITEMS).max(PILOT_MAX_ITEMS),
  })
  .superRefine((p, ctx) => {
    const issue = issuer(ctx);
    uniqueOptions(p.groups, "groups", issue);
    uniqueOptions(p.items, "items", issue);
    const groupKeys = new Set(p.groups.map((g) => g.key));
    for (const it of p.items) if (groupKeys.has(it.key)) issue(["items"], `key_shared_with_group:${it.key}`);
    for (const m of p.items.map((i) => mediaRefKey(i.illustration))) if (p.groups.some((g) => mediaRefKey(g.illustration) === m)) issue(["items"], `illustration_shared_with_group:${m}`);
    p.items.forEach((it, i) => {
      if (!groupKeys.has(it.groupKey)) issue(["items", i, "groupKey"], `unknown_group:${it.groupKey}`);
    });
    for (const g of p.groups) if (!p.items.some((it) => it.groupKey === g.key)) issue(["groups"], `empty_group:${g.key}`);
  });

export const compareQuantitiesPilotParams = z
  .strictObject({
    /** Which group the child is asked for: the one with the most things, or the fewest. */
    target: z.enum(["most", "fewest"]),
    groups: z
      .array(
        z.strictObject({
          ...illustratedOption,
          quantity: z.number().int().min(1).max(PILOT_MAX_QUANTITY),
          distribution: z.enum(PILOT_DISTRIBUTIONS).optional(),
        }),
      )
      .min(PILOT_MIN_GROUPS)
      .max(PILOT_MAX_GROUPS),
  })
  .superRefine((p, ctx) => {
    const issue = issuer(ctx);
    uniqueOptions(p.groups, "groups", issue);
    // Distinct quantities: exactly one group is the answer, whichever the target.
    for (const q of duplicatesOf(p.groups.map((g) => g.quantity))) issue(["groups"], `duplicate_quantity:${q}`);
  });

export const orderSequencePilotParams = z
  .strictObject({
    /** Listed in the CORRECT order. */
    items: z.array(z.strictObject(illustratedOption)).min(PILOT_MIN_STEPS).max(PILOT_MAX_STEPS),
    /** The order the cards are offered in: authored (never shuffled at runtime) and not already solved. */
    startOrder: z.array(pilotKey).min(PILOT_MIN_STEPS).max(PILOT_MAX_STEPS),
  })
  .superRefine((p, ctx) => {
    const issue = issuer(ctx);
    uniqueOptions(p.items, "items", issue);
    const keys = p.items.map((i) => i.key);
    if (!isPermutation(p.startOrder, keys)) issue(["startOrder"], "start_order_not_a_permutation");
    else if (p.startOrder.every((k, i) => k === keys[i])) issue(["startOrder"], "start_order_already_solved");
  });

export const buildCollectionPilotParams = z
  .strictObject({
    /** The identical thing the child places, one picture per token. */
    token: z.strictObject({ labelFr: safeText(60), illustration: mediaRef }),
    /** How many tokens exist in total. */
    supply: z.number().int().min(1).max(PILOT_MAX_SUPPLY),
    /** Where tokens go, with the count each must hold. Places may share a picture (identical plates). */
    targets: z
      .array(z.strictObject({ ...illustratedOption, count: z.number().int().min(1).max(PILOT_MAX_QUANTITY) }))
      .min(1)
      .max(PILOT_MAX_TARGETS),
    /** On-screen numbers, only where the lesson pedagogy allows them. */
    showNumbers: z.boolean(),
    /**
     * Visible model to rebuild: `quantity` copies of `token` (no picture of its own), drawn without a
     * numeral. Only with exactly one place, and `quantity` equals that place's count. No default: a
     * descriptor without a model keeps its canonical form.
     */
    model: z.strictObject({ quantity: z.number().int().min(1).max(PILOT_MAX_QUANTITY) }).optional(),
  })
  .superRefine((p, ctx) => {
    const issue = issuer(ctx);
    for (const k of duplicatesOf(p.targets.map((t) => t.key))) issue(["targets"], `duplicate_key:${k}`);
    for (const l of duplicatesOf(p.targets.map((t) => t.labelFr))) issue(["targets"], `duplicate_label:${l}`);
    const total = p.targets.reduce((n, t) => n + t.count, 0);
    if (p.supply < total) issue(["supply"], "supply_below_targets");
    // With one place, a supply equal to the count would be solved by emptying the supply.
    if (p.targets.length === 1 && p.supply === total) issue(["supply"], "supply_gives_the_answer");
    if (p.model) {
      if (p.targets.length !== 1) issue(["model"], "model_needs_single_target");
      else if (p.model.quantity !== total) issue(["model", "quantity"], "model_quantity_differs_from_target");
    }
  });

const quantityGroup = z.strictObject({
  ...illustratedOption,
  quantity: z.number().int().min(1).max(PILOT_MAX_QUANTITY),
  distribution: z.enum(PILOT_DISTRIBUTIONS).optional(),
});

export const matchEqualSetsPilotParams = z
  .strictObject({
    model: quantityGroup,
    groups: z.array(quantityGroup).min(PILOT_MIN_GROUPS).max(PILOT_MAX_GROUPS),
  })
  .superRefine((p, ctx) => {
    const issue = issuer(ctx);
    uniqueOptions(p.groups, "groups", issue);
    if (p.groups.some((g) => g.key === p.model.key)) issue(["model"], `key_shared_with_group:${p.model.key}`);
    // Option quantities stay distinct; only the answer equals the model.
    for (const q of duplicatesOf(p.groups.map((g) => g.quantity))) issue(["groups"], `duplicate_quantity:${q}`);
    const equal = p.groups.filter((g) => g.quantity === p.model.quantity);
    if (equal.length === 0) issue(["groups"], "no_equal_group");
    // The match must not be found by shape alone.
    if (p.model.distribution && equal.some((g) => g.distribution === p.model.distribution)) issue(["groups"], "match_shares_model_distribution");
  });

export const guidedPracticePilotParams = z
  .strictObject({
    steps: z.array(z.strictObject(illustratedOption)).min(1).max(PILOT_MAX_GUIDED_STEPS),
    /** How the adult leads the practice. */
    adultPromptFr: safeText(300),
  })
  .superRefine((p, ctx) => uniqueOptions(p.steps, "steps", issuer(ctx)));

/* ------------------------------------------------------------------ activities */

/** General renderer fields shared by every mechanic: French text + French audio everywhere. */
const activityCommon = {
  key: pilotKey,
  objectiveId,
  /** Introduction / demonstration (worked example). */
  introFr: safeText(300),
  introAudio: mediaRef,
  introIllustration: mediaRef,
  /** Instruction. */
  promptFr: safeText(160),
  promptAudio: mediaRef,
  /** Help on request (never a penalty). */
  helpFr: safeText(200),
  helpAudio: mediaRef,
  /** Feedback. */
  positiveFr: safeText(160),
  positiveAudio: mediaRef,
  retryFr: safeText(160),
  retryAudio: mediaRef,
};

export const listenAndChoosePilotActivity = z.strictObject({ ...activityCommon, kind: z.literal("listen_and_choose"), params: listenAndChoosePilotParams });
export const sortByGroupPilotActivity = z.strictObject({ ...activityCommon, kind: z.literal("sort_by_group"), params: sortByGroupPilotParams });
export const compareQuantitiesPilotActivity = z.strictObject({ ...activityCommon, kind: z.literal("compare_quantities"), params: compareQuantitiesPilotParams });

export const orderSequencePilotActivity = z.strictObject({ ...activityCommon, kind: z.literal("order_sequence"), params: orderSequencePilotParams });
export const buildCollectionPilotActivity = z.strictObject({ ...activityCommon, kind: z.literal("build_collection"), params: buildCollectionPilotParams });
export const matchEqualSetsPilotActivity = z.strictObject({ ...activityCommon, kind: z.literal("match_equal_sets"), params: matchEqualSetsPilotParams });
/** positive* is the neutral closing text; retry* stays required by the common shape and is never used. */
export const guidedPracticePilotActivity = z.strictObject({ ...activityCommon, kind: z.literal("guided_practice"), params: guidedPracticePilotParams });

export const pilotActivity = z.discriminatedUnion("kind", [
  listenAndChoosePilotActivity,
  sortByGroupPilotActivity,
  compareQuantitiesPilotActivity,
  orderSequencePilotActivity,
  buildCollectionPilotActivity,
  matchEqualSetsPilotActivity,
  guidedPracticePilotActivity,
]);
export type PilotActivity = z.infer<typeof pilotActivity>;

/* ------------------------------------------------------------------ media uses */

export type PilotMediaUse = { activityKey: string; role: string; kind: MediaKind; ref: MediaRef };

/** Every media reference of one activity, in a fixed order, with the kind it must resolve to. */
export function pilotActivityMediaUses(a: PilotActivity): PilotMediaUse[] {
  const mediaUse = (role: string, kind: MediaKind, ref: MediaRef): PilotMediaUse => ({ activityKey: a.key, role, kind, ref });
  const uses: PilotMediaUse[] = [
    mediaUse("intro_audio", "audio", a.introAudio),
    mediaUse("intro_illustration", "illustration", a.introIllustration),
    mediaUse("prompt_audio", "audio", a.promptAudio),
    mediaUse("help_audio", "audio", a.helpAudio),
    mediaUse("positive_audio", "audio", a.positiveAudio),
    mediaUse("retry_audio", "audio", a.retryAudio),
  ];
  switch (a.kind) {
    case "listen_and_choose":
      for (const c of a.params.choices) uses.push(mediaUse(`choice:${c.key}`, "illustration", c.illustration));
      break;
    case "sort_by_group":
      for (const g of a.params.groups) uses.push(mediaUse(`group:${g.key}`, "illustration", g.illustration));
      for (const it of a.params.items) uses.push(mediaUse(`item:${it.key}`, "illustration", it.illustration));
      break;
    case "compare_quantities":
      for (const g of a.params.groups) uses.push(mediaUse(`group:${g.key}`, "illustration", g.illustration));
      break;
    case "order_sequence":
      for (const it of a.params.items) uses.push(mediaUse(`item:${it.key}`, "illustration", it.illustration));
      break;
    case "build_collection":
      uses.push(mediaUse("token", "illustration", a.params.token.illustration));
      for (const t of a.params.targets) uses.push(mediaUse(`target:${t.key}`, "illustration", t.illustration));
      break;
    case "match_equal_sets":
      uses.push(mediaUse("model", "illustration", a.params.model.illustration));
      for (const g of a.params.groups) uses.push(mediaUse(`group:${g.key}`, "illustration", g.illustration));
      break;
    case "guided_practice":
      for (const s of a.params.steps) uses.push(mediaUse(`item:${s.key}`, "illustration", s.illustration));
      break;
    default: {
      const unreachable: never = a;
      return unreachable;
    }
  }
  return uses;
}

/** Every media reference of a pilot lesson (repeats included), with the kind it must resolve to. */
export function pilotMediaUses(lesson: Pick<PilotLesson, "activities">): PilotMediaUse[] {
  return lesson.activities.flatMap(pilotActivityMediaUses);
}

/* ------------------------------------------------------------------ lesson */

export const pilotLesson = z
  .strictObject({
    schema: z.literal(PILOT_SCHEMA),
    titleFr: safeText(120),
    /** Short French summary for the parent: what the child practises and how to help. */
    parentSummaryFr: safeText(400),
    objectiveIds: z.array(objectiveId).min(1).max(PILOT_MAX_OBJECTIVES),
    activities: z.array(pilotActivity).min(1).max(PILOT_MAX_ACTIVITIES),
  })
  .superRefine((l, ctx) => {
    const issue = issuer(ctx);
    for (const d of duplicatesOf(l.objectiveIds)) issue(["objectiveIds"], `duplicate_objective:${d}`);
    for (const k of duplicatesOf(l.activities.map((a) => a.key))) issue(["activities"], `duplicate_activity_key:${k}`);
    const listed = new Set(l.objectiveIds);
    const served = new Set(l.activities.map((a) => a.objectiveId));
    l.activities.forEach((a, i) => {
      if (!listed.has(a.objectiveId)) issue(["activities", i, "objectiveId"], `objective_not_in_lesson:${a.objectiveId}`);
      if (mediaRefKey(a.positiveAudio) === mediaRefKey(a.retryAudio)) issue(["activities", i, "retryAudio"], "positive_and_retry_share_audio");
      if (a.positiveFr === a.retryFr) issue(["activities", i, "retryFr"], "positive_and_retry_share_text");
    });
    for (const o of l.objectiveIds) if (!served.has(o)) issue(["objectiveIds"], `objective_not_served:${o}`);

    // One pinned (mediaId, version) has one digest and one kind across the whole lesson.
    const digest = new Map<string, string>();
    const kind = new Map<string, MediaKind>();
    for (const u of pilotMediaUses(l)) {
      const k = mediaRefKey(u.ref);
      const d = digest.get(k);
      if (d === undefined) digest.set(k, u.ref.sha256);
      else if (d !== u.ref.sha256) issue(["activities"], `media_digest_conflict:${k}`);
      const kd = kind.get(k);
      if (kd === undefined) kind.set(k, u.kind);
      else if (kd !== u.kind) issue(["activities"], `media_kind_conflict:${k}`);
    }
  });
export type PilotLesson = z.infer<typeof pilotLesson>;

/* ------------------------------------------------------------------ answers */

export const pilotAnswer = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("listen_and_choose"), choiceKey: pilotKey }),
  z.strictObject({
    kind: z.literal("sort_by_group"),
    /** One assignment per item (all items, each once), in any order. */
    assignments: z
      .array(z.strictObject({ itemKey: pilotKey, groupKey: pilotKey }))
      .min(1)
      .max(PILOT_MAX_ITEMS)
      .refine((as) => duplicatesOf(as.map((a) => a.itemKey)).length === 0, { message: "duplicate_item_assignment" }),
  }),
  z.strictObject({ kind: z.literal("compare_quantities"), groupKey: pilotKey }),
  z.strictObject({
    kind: z.literal("order_sequence"),
    orderedKeys: z
      .array(pilotKey)
      .min(PILOT_MIN_STEPS)
      .max(PILOT_MAX_STEPS)
      .refine((ks) => duplicatesOf(ks).length === 0, { message: "duplicate_ordered_key" }),
  }),
  z.strictObject({
    kind: z.literal("build_collection"),
    /** One count per place (all places, each once), in any order. */
    counts: z
      .array(z.strictObject({ targetKey: pilotKey, count: z.number().int().min(0).max(PILOT_MAX_SUPPLY) }))
      .min(1)
      .max(PILOT_MAX_TARGETS)
      .refine((cs) => duplicatesOf(cs.map((c) => c.targetKey)).length === 0, { message: "duplicate_target_count" }),
  }),
  z.strictObject({ kind: z.literal("match_equal_sets"), groupKey: pilotKey }),
  z.strictObject({ kind: z.literal("guided_practice"), done: z.literal(true) }),
]);
export type PilotAnswer = z.infer<typeof pilotAnswer>;

/** User-safe outcome: never a score. "invalid" means the submission is malformed for this activity. */
export type PilotResult = "correct" | "retry" | "invalid";
export const PILOT_RESULTS = ["correct", "retry", "invalid"] as const satisfies readonly PilotResult[];

/**
 * Check an untrusted answer against an already-validated activity. Never throws.
 * - invalid: unparseable, other kind, unknown key, or (sort) not exactly one assignment per item.
 * - retry: well-formed but not right (gentle retry feedback follows; no penalty is recorded here).
 * - correct: right.
 */
export function checkPilotAnswer(activity: PilotActivity, raw: unknown): PilotResult {
  try {
    const parsed = pilotAnswer.safeParse(raw);
    if (!parsed.success) return "invalid";
    const answer = parsed.data;
    if (answer.kind !== activity.kind) return "invalid";

    if (answer.kind === "listen_and_choose" && activity.kind === "listen_and_choose") {
      if (!activity.params.choices.some((c) => c.key === answer.choiceKey)) return "invalid";
      return answer.choiceKey === activity.params.correctKey ? "correct" : "retry";
    }

    if (answer.kind === "sort_by_group" && activity.kind === "sort_by_group") {
      const groups = new Set(activity.params.groups.map((g) => g.key));
      const expected = new Map(activity.params.items.map((it) => [it.key, it.groupKey] as const));
      if (answer.assignments.length !== expected.size) return "invalid";
      let allRight = true;
      for (const a of answer.assignments) {
        const want = expected.get(a.itemKey);
        if (want === undefined || !groups.has(a.groupKey)) return "invalid";
        if (want !== a.groupKey) allRight = false;
      }
      return allRight ? "correct" : "retry";
    }

    if (answer.kind === "compare_quantities" && activity.kind === "compare_quantities") {
      const gs = activity.params.groups;
      if (!gs.some((g) => g.key === answer.groupKey)) return "invalid";
      const pick = activity.params.target === "most" ? Math.max(...gs.map((g) => g.quantity)) : Math.min(...gs.map((g) => g.quantity));
      const winners = gs.filter((g) => g.quantity === pick);
      if (winners.length !== 1) return "invalid"; // unreachable for a validated activity
      return winners[0]!.key === answer.groupKey ? "correct" : "retry";
    }

    if (answer.kind === "order_sequence" && activity.kind === "order_sequence") {
      const keys = activity.params.items.map((i) => i.key);
      if (!isPermutation(answer.orderedKeys, keys)) return "invalid";
      return answer.orderedKeys.every((k, i) => k === keys[i]) ? "correct" : "retry";
    }

    if (answer.kind === "build_collection" && activity.kind === "build_collection") {
      const { targets, supply } = activity.params;
      const expected = new Map(targets.map((t) => [t.key, t.count] as const));
      if (answer.counts.length !== expected.size || !answer.counts.every((c) => expected.has(c.targetKey))) return "invalid";
      if (answer.counts.reduce((n, c) => n + c.count, 0) > supply) return "invalid";
      return answer.counts.every((c) => expected.get(c.targetKey) === c.count) ? "correct" : "retry";
    }

    if (answer.kind === "match_equal_sets" && activity.kind === "match_equal_sets") {
      const chosen = activity.params.groups.find((g) => g.key === answer.groupKey);
      if (!chosen) return "invalid";
      return chosen.quantity === activity.params.model.quantity ? "correct" : "retry";
    }

    if (answer.kind === "guided_practice" && activity.kind === "guided_practice") return "correct";
    return "invalid";
  } catch {
    return "invalid";
  }
}

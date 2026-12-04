/**
 * TEKA-V2-P03-A: pure pilot playable descriptor ("teka-v2-pilot/1") and answer checking.
 * Fixtures are fictional educational practice; no database, app, network or media bytes.
 */
import { describe, expect, it } from "vitest";
import {
  checkPilotAnswer,
  pilotActivity,
  pilotAnswer,
  pilotLesson,
  pilotMediaUses,
  PILOT_DISTRIBUTIONS,
  PILOT_MAX_ITEMS,
  PILOT_SCHEMA,
  type PilotActivity,
  type PilotLesson,
} from "@/shared/contracts/v2/pilot";

/* ------------------------------------------------------------------ fixtures */

const digests = new Map<string, string>();
/** Pinned ref with a stable fictional digest per media id. */
const ref = (id: string) => {
  if (!digests.has(id)) digests.set(id, (digests.size + 1).toString(16).padStart(64, "0"));
  return { mediaId: `MED2-${id}`, version: 1, sha256: digests.get(id)! };
};

const renderer = (p: string, promptFr: string) => ({
  introFr: "Regarde et écoute l'exemple.",
  introAudio: ref(`${p}-INTRO`),
  introIllustration: ref(`${p}-DEMO`),
  promptFr,
  promptAudio: ref(`${p}-PROMPT`),
  helpFr: "Écoute encore la consigne, puis essaie.",
  helpAudio: ref(`${p}-HELP`),
  positiveFr: "Bravo, c'est bien ça !",
  positiveAudio: ref(`${p}-BRAVO`),
  retryFr: "Essayons encore ensemble.",
  retryAudio: ref(`${p}-ENCORE`),
});

const LISTEN = {
  key: "ecoute-chat",
  kind: "listen_and_choose",
  objectiveId: "LAN.VOC.PS.01",
  ...renderer("A1", "Montre-moi le chat."),
  params: {
    choices: [
      { key: "chat", labelFr: "le chat", illustration: ref("CHAT") },
      { key: "chien", labelFr: "le chien", illustration: ref("CHIEN") },
      { key: "vache", labelFr: "la vache", illustration: ref("VACHE") },
    ],
    correctKey: "chat",
  },
};

const SORT = {
  key: "range-fruits-legumes",
  kind: "sort_by_group",
  objectiveId: "MAT.TRI.PS.01",
  ...renderer("A2", "Touche une image, puis touche son panier."),
  params: {
    groups: [
      { key: "fruits", labelFr: "les fruits", illustration: ref("PANIER-FRUITS") },
      { key: "legumes", labelFr: "les légumes", illustration: ref("PANIER-LEGUMES") },
    ],
    items: [
      { key: "pomme", labelFr: "la pomme", illustration: ref("POMME"), groupKey: "fruits" },
      { key: "banane", labelFr: "la banane", illustration: ref("BANANE"), groupKey: "fruits" },
      { key: "carotte", labelFr: "la carotte", illustration: ref("CAROTTE"), groupKey: "legumes" },
    ],
  },
};

const COMPARE = {
  key: "plus-de-balles",
  kind: "compare_quantities",
  objectiveId: "MAT.NUM.PS.01",
  ...renderer("A3", "Montre-moi le panier qui a le plus de balles."),
  params: {
    target: "most",
    groups: [
      { key: "panier-a", labelFr: "le panier jaune", illustration: ref("BALLES-2"), quantity: 2 },
      { key: "panier-b", labelFr: "le panier vert", illustration: ref("BALLES-5"), quantity: 5 },
    ],
  },
};

const LESSON = {
  schema: "teka-v2-pilot/1",
  titleFr: "Les animaux, les fruits et les balles",
  parentSummaryFr: "Votre enfant écoute, choisit, range et compare. Laissez-le essayer, puis aidez-le avec la consigne.",
  objectiveIds: ["LAN.VOC.PS.01", "MAT.TRI.PS.01", "MAT.NUM.PS.01"],
  activities: [LISTEN, SORT, COMPARE],
};

const clone = <T>(v: T): T => structuredClone(v);
const messages = (v: unknown) => {
  const r = pilotLesson.safeParse(v);
  return r.success ? [] : r.error.issues.map((i) => i.message);
};
const codes = (v: unknown) => {
  const r = pilotLesson.safeParse(v);
  return r.success ? [] : r.error.issues.map((i) => i.code);
};
const withActivity = (i: number, patch: (a: Record<string, unknown> & { params: Record<string, unknown> }) => void) => {
  const l = clone(LESSON) as unknown as { activities: (Record<string, unknown> & { params: Record<string, unknown> })[] };
  patch(l.activities[i]!);
  return l;
};
const parsedActivity = (raw: unknown): PilotActivity => pilotActivity.parse(raw);

/* ------------------------------------------------------------------ descriptor */

describe("pilotLesson descriptor", () => {
  it("accepts the representative three-mechanic lesson and round-trips through JSON unchanged", () => {
    const parsed: PilotLesson = pilotLesson.parse(LESSON);
    expect(parsed.schema).toBe(PILOT_SCHEMA);
    expect(parsed.activities.map((a) => a.kind)).toEqual(["listen_and_choose", "sort_by_group", "compare_quantities"]);
    expect(JSON.parse(JSON.stringify(parsed))).toEqual(LESSON);
    expect(pilotLesson.parse(JSON.parse(JSON.stringify(parsed)))).toEqual(parsed);
  });

  it("carries no lesson id or version itself (the parent record pins the immutable lesson version)", () => {
    expect(codes({ ...LESSON, lesson: { lessonId: "LSN2-PS-0001", version: 1 } })).toContain("unrecognized_keys");
  });

  it("refuses any score, timer, attempt limit or other unknown field, at every level", () => {
    expect(codes({ ...LESSON, score: 10 })).toContain("unrecognized_keys");
    expect(codes(withActivity(0, (a) => (a.timeLimitMs = 30_000)))).toContain("unrecognized_keys");
    expect(codes(withActivity(0, (a) => (a.points = 1)))).toContain("unrecognized_keys");
    expect(codes(withActivity(1, (a) => (a.params.maxAttempts = 3)))).toContain("unrecognized_keys");
    expect(codes(withActivity(1, (a) => (a.params.dragAndDrop = true)))).toContain("unrecognized_keys");
  });

  it("refuses an unknown schema version and an unknown mechanic", () => {
    expect(pilotLesson.safeParse({ ...LESSON, schema: "teka-v2-pilot/2" }).success).toBe(false);
    expect(pilotLesson.safeParse(withActivity(0, (a) => (a.kind = "drag_and_drop"))).success).toBe(false);
  });

  it("requires French audio for the introduction, instruction, help and both feedbacks, and the demo illustration", () => {
    for (const field of ["introAudio", "introIllustration", "promptAudio", "helpAudio", "positiveAudio", "retryAudio"]) {
      expect(pilotLesson.safeParse(withActivity(0, (a) => delete a[field])).success, field).toBe(false);
      expect(pilotLesson.safeParse(withActivity(0, (a) => (a[field] = null))).success, field).toBe(false);
    }
  });

  it("requires text alternatives and keeps them plain text", () => {
    for (const field of ["introFr", "promptFr", "helpFr", "positiveFr", "retryFr"]) {
      expect(pilotLesson.safeParse(withActivity(0, (a) => delete a[field])).success, field).toBe(false);
    }
    expect(messages(withActivity(0, (a) => (a.promptFr = "<b>Montre</b> le chat")))).toContain("unsafe_text:markup");
    expect(messages({ ...LESSON, titleFr: "Voir https://exemple.test" })).toContain("unsafe_text:url");
    expect(messages(withActivity(2, (a) => (a.params.groups as { labelFr: string }[])[0]!.labelFr = "{{x}}"))).toContain("unsafe_text:template_syntax");
  });

  it("uses the Phase 02 pinned media ref shape (no URL, no path)", () => {
    expect(pilotLesson.safeParse(withActivity(0, (a) => (a.promptAudio = { ...ref("X"), url: "https://cdn.test/a.ogg" }))).success).toBe(false);
    expect(pilotLesson.safeParse(withActivity(0, (a) => (a.promptAudio = { mediaId: "../etc", version: 1, sha256: "0".repeat(64) }))).success).toBe(false);
    expect(pilotLesson.safeParse(withActivity(0, (a) => (a.promptAudio = { ...ref("A1-PROMPT"), sha256: "XYZ" }))).success).toBe(false);
  });

  it("checks objectives: unique, every activity objective listed, every listed objective served", () => {
    expect(messages({ ...LESSON, objectiveIds: [...LESSON.objectiveIds, "LAN.VOC.PS.01"] })).toContain("duplicate_objective:LAN.VOC.PS.01");
    expect(messages({ ...LESSON, objectiveIds: [...LESSON.objectiveIds, "LAN.VOC.PS.09"] })).toContain("objective_not_served:LAN.VOC.PS.09");
    expect(messages({ ...LESSON, objectiveIds: ["LAN.VOC.PS.01", "MAT.TRI.PS.01"] })).toContain("objective_not_in_lesson:MAT.NUM.PS.01");
  });

  it("refuses duplicate activity keys and identical positive / retry feedback", () => {
    expect(messages({ ...LESSON, activities: [LISTEN, { ...SORT, key: "ecoute-chat" }, COMPARE] })).toContain("duplicate_activity_key:ecoute-chat");
    expect(messages(withActivity(0, (a) => (a.retryAudio = a.positiveAudio)))).toContain("positive_and_retry_share_audio");
    expect(messages(withActivity(0, (a) => (a.retryFr = a.positiveFr)))).toContain("positive_and_retry_share_text");
  });

  it("refuses one pinned media version used with two digests or two kinds", () => {
    expect(messages(withActivity(1, (a) => (a.promptAudio = { ...ref("A1-PROMPT"), sha256: "f".repeat(64) })))).toContain("media_digest_conflict:MED2-A1-PROMPT@1");
    expect(messages(withActivity(1, (a) => (a.introIllustration = ref("A1-PROMPT"))))).toContain("media_kind_conflict:MED2-A1-PROMPT@1");
  });

  it("listen_and_choose: correctKey names a choice; keys, labels and illustrations unique; 2..4 choices", () => {
    expect(messages(withActivity(0, (a) => (a.params.correctKey = "lapin")))).toContain("correct_key_not_a_choice");
    const choices = LISTEN.params.choices;
    expect(messages(withActivity(0, (a) => (a.params.choices = [choices[0], { ...choices[1], key: "chat" }])))).toContain("duplicate_key:chat");
    expect(messages(withActivity(0, (a) => (a.params.choices = [choices[0], { ...choices[1], labelFr: "le chat" }])))).toContain("duplicate_label:le chat");
    expect(messages(withActivity(0, (a) => (a.params.choices = [choices[0], { ...choices[1], illustration: ref("CHAT") }])))).toContain("duplicate_illustration:MED2-CHAT@1");
    expect(pilotLesson.safeParse(withActivity(0, (a) => (a.params.choices = [choices[0]]))).success).toBe(false);
    const five = ["a", "b", "c", "d", "e"].map((k) => ({ key: k, labelFr: `choix ${k}`, illustration: ref(`C-${k.toUpperCase()}`) }));
    expect(pilotLesson.safeParse(withActivity(0, (a) => ((a.params.choices = five), (a.params.correctKey = "a")))).success).toBe(false);
  });

  it("sort_by_group: items name known groups, no empty group, no key or illustration shared, bounded", () => {
    expect(messages(withActivity(1, (a) => ((a.params.items as { groupKey: string }[])[2]!.groupKey = "viandes")))).toContain("unknown_group:viandes");
    expect(messages(withActivity(1, (a) => ((a.params.items as { groupKey: string }[])[2]!.groupKey = "fruits")))).toContain("empty_group:legumes");
    expect(messages(withActivity(1, (a) => ((a.params.items as { key: string }[])[0]!.key = "fruits")))).toContain("key_shared_with_group:fruits");
    expect(messages(withActivity(1, (a) => ((a.params.items as { illustration: unknown }[])[0]!.illustration = ref("PANIER-FRUITS"))))).toContain(
      "illustration_shared_with_group:MED2-PANIER-FRUITS@1",
    );
    const many = Array.from({ length: PILOT_MAX_ITEMS + 1 }, (_, i) => ({ key: `objet-${i}`, labelFr: `objet ${i}`, illustration: ref(`OBJ-${i}`), groupKey: i % 2 ? "fruits" : "legumes" }));
    expect(pilotLesson.safeParse(withActivity(1, (a) => (a.params.items = many))).success).toBe(false);
    const groups = SORT.params.groups;
    const four = [...groups, { key: "g3", labelFr: "g3", illustration: ref("G3") }, { key: "g4", labelFr: "g4", illustration: ref("G4") }];
    expect(pilotLesson.safeParse(withActivity(1, (a) => (a.params.groups = four))).success).toBe(false);
  });

  it("compare_quantities: distinct bounded quantities so exactly one group answers", () => {
    expect(messages(withActivity(2, (a) => ((a.params.groups as { quantity: number }[])[1]!.quantity = 2)))).toContain("duplicate_quantity:2");
    expect(pilotLesson.safeParse(withActivity(2, (a) => ((a.params.groups as { quantity: number }[])[1]!.quantity = 11))).success).toBe(false);
    expect(pilotLesson.safeParse(withActivity(2, (a) => ((a.params.groups as { quantity: number }[])[1]!.quantity = 0))).success).toBe(false);
    expect(pilotLesson.safeParse(withActivity(2, (a) => (a.params.target = "equal"))).success).toBe(false);
  });

  it("compare_quantities: an optional distribution, only compact or spread, kept as authored", () => {
    const groups = (a: { params: Record<string, unknown> }) => a.params.groups as Record<string, unknown>[];
    expect(PILOT_DISTRIBUTIONS).toEqual(["compact", "spread"]);
    const configured = withActivity(2, (a) => {
      groups(a)[0]!.distribution = "spread";
      groups(a)[1]!.distribution = "compact";
    });
    const parsed = pilotLesson.parse(configured);
    const compare = parsed.activities[2]!;
    expect(compare.kind === "compare_quantities" && compare.params.groups.map((g) => g.distribution)).toEqual(["spread", "compact"]);
    expect(JSON.parse(JSON.stringify(parsed))).toEqual(configured);
    // Absent stays absent (no default injected), and one group may be configured alone.
    expect(Object.hasOwn((pilotLesson.parse(LESSON).activities[2] as { params: { groups: object[] } }).params.groups[0]!, "distribution")).toBe(false);
    expect(pilotLesson.safeParse(withActivity(2, (a) => (groups(a)[0]!.distribution = "compact"))).success).toBe(true);
    // Same distribution in two groups is allowed (the count, not the layout, answers).
    expect(pilotLesson.safeParse(withActivity(2, (a) => groups(a).forEach((g) => (g.distribution = "spread")))).success).toBe(true);
    for (const bad of ["random", "COMPACT", "", null, 1]) {
      expect(pilotLesson.safeParse(withActivity(2, (a) => (groups(a)[0]!.distribution = bad))).success, String(bad)).toBe(false);
    }
    // Only compare groups carry it.
    expect(codes(withActivity(1, (a) => ((a.params.groups as Record<string, unknown>[])[0]!.distribution = "compact")))).toContain("unrecognized_keys");
    expect(codes(withActivity(0, (a) => ((a.params.choices as Record<string, unknown>[])[0]!.distribution = "compact")))).toContain("unrecognized_keys");
  });

  it("bounds the lesson to 6 activities", () => {
    const seven = Array.from({ length: 7 }, (_, i) => ({ ...LISTEN, key: `ecoute-${i}` }));
    expect(pilotLesson.safeParse({ ...LESSON, objectiveIds: ["LAN.VOC.PS.01"], activities: seven }).success).toBe(false);
  });
});

/* ------------------------------------------------------------------ media uses */

describe("pilotMediaUses", () => {
  it("lists every pinned ref with its role and required kind, in a fixed order", () => {
    const uses = pilotMediaUses(pilotLesson.parse(LESSON));
    // 6 renderer refs per activity + 3 choices + (2 groups + 3 items) + 2 groups.
    expect(uses).toHaveLength(6 * 3 + 3 + 5 + 2);
    expect(uses.slice(0, 9)).toEqual([
      { activityKey: "ecoute-chat", role: "intro_audio", kind: "audio", ref: ref("A1-INTRO") },
      { activityKey: "ecoute-chat", role: "intro_illustration", kind: "illustration", ref: ref("A1-DEMO") },
      { activityKey: "ecoute-chat", role: "prompt_audio", kind: "audio", ref: ref("A1-PROMPT") },
      { activityKey: "ecoute-chat", role: "help_audio", kind: "audio", ref: ref("A1-HELP") },
      { activityKey: "ecoute-chat", role: "positive_audio", kind: "audio", ref: ref("A1-BRAVO") },
      { activityKey: "ecoute-chat", role: "retry_audio", kind: "audio", ref: ref("A1-ENCORE") },
      { activityKey: "ecoute-chat", role: "choice:chat", kind: "illustration", ref: ref("CHAT") },
      { activityKey: "ecoute-chat", role: "choice:chien", kind: "illustration", ref: ref("CHIEN") },
      { activityKey: "ecoute-chat", role: "choice:vache", kind: "illustration", ref: ref("VACHE") },
    ]);
    expect(uses.filter((u) => u.activityKey === "range-fruits-legumes").map((u) => u.role).slice(6)).toEqual([
      "group:fruits",
      "group:legumes",
      "item:pomme",
      "item:banane",
      "item:carotte",
    ]);
    expect(uses.filter((u) => u.kind === "audio")).toHaveLength(15);
    expect(new Set(uses.map((u) => u.kind))).toEqual(new Set(["audio", "illustration"]));
  });
});

/* ------------------------------------------------------------------ answers */

describe("checkPilotAnswer", () => {
  const listen = parsedActivity(LISTEN);
  const sort = parsedActivity(SORT);
  const compare = parsedActivity(COMPARE);
  const allSorted = [
    { itemKey: "carotte", groupKey: "legumes" },
    { itemKey: "pomme", groupKey: "fruits" },
    { itemKey: "banane", groupKey: "fruits" },
  ];

  it("listen_and_choose: correct / retry / invalid", () => {
    expect(checkPilotAnswer(listen, { kind: "listen_and_choose", choiceKey: "chat" })).toBe("correct");
    expect(checkPilotAnswer(listen, { kind: "listen_and_choose", choiceKey: "chien" })).toBe("retry");
    expect(checkPilotAnswer(listen, { kind: "listen_and_choose", choiceKey: "lapin" })).toBe("invalid");
    expect(checkPilotAnswer(listen, { kind: "compare_quantities", groupKey: "chat" })).toBe("invalid");
  });

  it("sort_by_group: complete selection assignments in any order; duplicates, gaps and unknowns are invalid", () => {
    expect(checkPilotAnswer(sort, { kind: "sort_by_group", assignments: allSorted })).toBe("correct");
    expect(checkPilotAnswer(sort, { kind: "sort_by_group", assignments: [...allSorted.slice(0, 2), { itemKey: "banane", groupKey: "legumes" }] })).toBe("retry");
    expect(checkPilotAnswer(sort, { kind: "sort_by_group", assignments: allSorted.slice(0, 2) })).toBe("invalid");
    expect(checkPilotAnswer(sort, { kind: "sort_by_group", assignments: [...allSorted.slice(0, 2), { itemKey: "pomme", groupKey: "fruits" }] })).toBe("invalid");
    expect(checkPilotAnswer(sort, { kind: "sort_by_group", assignments: [...allSorted.slice(0, 2), { itemKey: "banane", groupKey: "viandes" }] })).toBe("invalid");
    expect(checkPilotAnswer(sort, { kind: "sort_by_group", assignments: [...allSorted.slice(0, 2), { itemKey: "kiwi", groupKey: "fruits" }] })).toBe("invalid");
    expect(checkPilotAnswer(sort, { kind: "sort_by_group", assignments: [] })).toBe("invalid");
    const tooMany = Array.from({ length: PILOT_MAX_ITEMS + 1 }, (_, i) => ({ itemKey: `objet-${i}`, groupKey: "fruits" }));
    expect(checkPilotAnswer(sort, { kind: "sort_by_group", assignments: tooMany })).toBe("invalid");
  });

  it("pilotAnswer refuses duplicate item assignments at parse time", () => {
    const r = pilotAnswer.safeParse({ kind: "sort_by_group", assignments: [allSorted[0], allSorted[0]] });
    expect(r.success).toBe(false);
    expect(r.success ? [] : r.error.issues.map((i) => i.message)).toContain("duplicate_item_assignment");
  });

  it("compare_quantities: most and fewest", () => {
    expect(checkPilotAnswer(compare, { kind: "compare_quantities", groupKey: "panier-b" })).toBe("correct");
    expect(checkPilotAnswer(compare, { kind: "compare_quantities", groupKey: "panier-a" })).toBe("retry");
    expect(checkPilotAnswer(compare, { kind: "compare_quantities", groupKey: "panier-z" })).toBe("invalid");
    const fewest = parsedActivity({ ...COMPARE, params: { ...COMPARE.params, target: "fewest" } });
    expect(checkPilotAnswer(fewest, { kind: "compare_quantities", groupKey: "panier-a" })).toBe("correct");
    expect(checkPilotAnswer(fewest, { kind: "compare_quantities", groupKey: "panier-b" })).toBe("retry");
  });

  it("never throws and answers invalid for malformed or hostile input", () => {
    const hostile: unknown[] = [
      undefined,
      null,
      42,
      "chat",
      [],
      {},
      { kind: "listen_and_choose" },
      { kind: "listen_and_choose", choiceKey: "chat", score: 1 },
      { kind: "listen_and_choose", choiceKey: "CHAT" },
      { kind: "listen_and_choose", choiceKey: "x".repeat(200) },
      JSON.parse('{"kind":"listen_and_choose","choiceKey":"chat","__proto__":{"polluted":true}}'),
      { kind: "sort_by_group", assignments: "all" },
    ];
    for (const h of hostile) for (const a of [listen, sort, compare]) expect(checkPilotAnswer(a, h)).toBe("invalid");
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
  });

  it("returns only the three user-safe results, never a number", () => {
    const results = new Set([
      checkPilotAnswer(listen, { kind: "listen_and_choose", choiceKey: "chat" }),
      checkPilotAnswer(listen, { kind: "listen_and_choose", choiceKey: "chien" }),
      checkPilotAnswer(listen, null),
    ]);
    expect(results).toEqual(new Set(["correct", "retry", "invalid"]));
  });
});

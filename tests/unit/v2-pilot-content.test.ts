/**
 * TEKA-V2-P03 pilot CONTENT: the three local fixture lessons in content/v2/pilot/ and their media
 * request index, checked against the real "teka-v2-pilot/1" contract and the authoring rules of
 * docs/v2-phase03/CONTENT.md. Pure file reads: no database, app, network or media bytes.
 *
 * The authored refs are deliberately UNPINNED ({ mediaId, version }): no media bytes exist yet, so
 * any sha256 would be invented. `pinForValidation` adds a validation-only digest derived from the
 * ref key so the real `pilotLesson` schema can be applied; it is never written back to content.
 */
import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { COPY } from "@/components/v2/pilot/copy";
import { QUANTITY_ANCHOR_GRID, distributionAnchors, distributionCells } from "@/components/v2/pilot/layout";
import { isoWeekdayOf, safeTextIssue, yearMonthOf } from "@/shared/contracts/v2/common";
import { audioMedia, illustrationMedia, mediaId as mediaIdSchema, mediaRefKey } from "@/shared/contracts/v2/media";
import { checkPilotAnswer, pilotLesson, pilotMediaUses, type PilotActivity, type PilotLesson } from "@/shared/contracts/v2/pilot";

const ROOT = path.resolve(import.meta.dirname, "../..");
const PILOT_DIR = "content/v2/pilot";
const readJson = (p: string): unknown => JSON.parse(readFileSync(path.join(ROOT, p), "utf8"));

/* ------------------------------------------------------------------ load */

const FILES = {
  PS: "ps-les-mots-du-jardin.json",
  MS: "ms-le-panier-d-oka.json",
  GS: "gs-les-coquillages-d-oka.json",
} as const;
type Grade = keyof typeof FILES;
const GRADES = Object.keys(FILES) as Grade[];
const MEDIA_FILE = "media-requests.json";

const EXPECTED = {
  PS: { objectiveId: "LAN.VOC.PS.01", titleFr: "Les mots du jardin", kind: "listen_and_choose" },
  MS: { objectiveId: "LAN.VOC.MS.02", titleFr: "Le panier d’Oka", kind: "sort_by_group" },
  GS: { objectiveId: "MAT.CARD.GS.01", titleFr: "Les coquillages d’Oka", kind: "compare_quantities" },
} as const;
const PLANNED_DATE = "2026-09-03";

interface Fixture {
  fixture: string;
  provisional: boolean;
  grade: string;
  plannedDate: string;
  mediaPinning: string;
  lesson: unknown;
}
const raw = Object.fromEntries(GRADES.map((g) => [g, readJson(`${PILOT_DIR}/${FILES[g]}`) as Fixture])) as Record<Grade, Fixture>;

/** Validation-only digest: derived from the ref key, NOT from any bytes. Never stored. */
const validationDigest = (id: string, version: number) => createHash("sha256").update(`validation-only:${id}@${version}`).digest("hex");
function pinForValidation(v: unknown): unknown {
  if (Array.isArray(v)) return v.map(pinForValidation);
  if (v && typeof v === "object") {
    const o = v as Record<string, unknown>;
    const keys = Object.keys(o).sort();
    if (keys.length === 2 && keys[0] === "mediaId" && keys[1] === "version") {
      return { mediaId: o.mediaId, version: o.version, sha256: validationDigest(String(o.mediaId), Number(o.version)) };
    }
    return Object.fromEntries(Object.entries(o).map(([k, x]) => [k, pinForValidation(x)]));
  }
  return v;
}
const lessons = Object.fromEntries(GRADES.map((g) => [g, pilotLesson.parse(pinForValidation(raw[g].lesson))])) as Record<Grade, PilotLesson>;

interface GroupSpec {
  quantity: number;
  layout: "COMPACT" | "SPREAD";
  shellStyle: string;
  cells: [number, number][];
}
interface MediaRequest {
  mediaId: string;
  version: number;
  kind: "illustration" | "audio";
  role?: string;
  grades: string[];
  usedBy: string[];
  altFr?: string;
  contentDetail?: string;
  transcriptFr?: string;
  group?: GroupSpec;
}
interface MediaIndex {
  schema: string;
  provisional: boolean;
  note: string;
  illustrationStyle: string;
  groupCanvas: { grid: number; rule: string };
  requests: MediaRequest[];
}
const media = readJson(`${PILOT_DIR}/${MEDIA_FILE}`) as MediaIndex;
const requestById = new Map(media.requests.map((r) => [r.mediaId, r]));

/* ------------------------------------------------------------------ helpers */

/** Every (key, value) pair of a JSON tree. */
function walk(v: unknown, visit: (key: string | null, value: unknown) => void, key: string | null = null): void {
  visit(key, v);
  if (Array.isArray(v)) v.forEach((x) => walk(x, visit, null));
  else if (v && typeof v === "object") for (const [k, x] of Object.entries(v)) walk(x, visit, k);
}
const hasWord = (text: string, word: string) => new RegExp(`(^|[^\\p{L}])${word}([^\\p{L}]|$)`, "iu").test(text);
const NUMBER_WORDS: Record<number, string> = { 1: "un", 2: "deux", 3: "trois", 4: "quatre", 5: "cinq", 6: "six", 7: "sept", 8: "huit", 9: "neuf", 10: "dix" };
const AUDIO_PART: Record<string, { part: string; field: "introFr" | "promptFr" | "helpFr" | "positiveFr" | "retryFr" }> = {
  intro_audio: { part: "INTRO", field: "introFr" },
  prompt_audio: { part: "PROMPT", field: "promptFr" },
  help_audio: { part: "HELP", field: "helpFr" },
  positive_audio: { part: "POS", field: "positiveFr" },
  retry_audio: { part: "RETRY", field: "retryFr" },
};
const ART = {
  APPLE: "MED2-PILOT-ART-APPLE",
  MANGO: "MED2-PILOT-ART-MANGO",
  BANANA: "MED2-PILOT-ART-BANANA",
  LEAF: "MED2-PILOT-ART-LEAF",
  FLOWER: "MED2-PILOT-ART-FLOWER",
  BASKET: "MED2-PILOT-ART-BASKET",
  CAT: "MED2-PILOT-ART-CAT",
  BIRD: "MED2-PILOT-ART-BIRD",
  HEN: "MED2-PILOT-ART-HEN",
  TURTLE: "MED2-PILOT-ART-TURTLE",
  SHELL: "MED2-PILOT-ART-SHELL",
} as const;
const HERO = "MED2-PILOT-GARDEN";
const GROUP_ID_RE = /^MED2-PILOT-ART-GROUP-(\d+)-(COMPACT|SPREAD)$/;
const DEMO = {
  MS_GROUPING: "MED2-PILOT-ART-DEMO-MS-GROUPING",
  GS_2_4: "MED2-PILOT-ART-DEMO-GS-2-4",
  GS_3_7: "MED2-PILOT-ART-DEMO-GS-3-7",
  GS_5_3: "MED2-PILOT-ART-DEMO-GS-5-3",
} as const;
const GS_DEMO_RE = /^MED2-PILOT-ART-DEMO-GS-(\d+)-(\d+)$/;
/** The exact introduction picture of every activity ("<grade>:<activityKey>"). */
const INTRO_PICTURE: Record<string, string> = {
  "PS:ecoute-pomme": HERO, // welcome hero of the first, guided activity
  "PS:ecoute-fleur": ART.LEAF, // « si j’entends la feuille… »
  "PS:ecoute-mangue": ART.BASKET, // « si j’entends le panier… »
  "MS:tri-1": DEMO.MS_GROUPING, // apple with basket, cat with turtle
  "MS:tri-2": ART.BANANA, // « la banane est un fruit »
  "MS:tri-3": ART.CAT, // « le chat est un animal »
  "GS:compare-1": DEMO.GS_2_4,
  "GS:compare-2": DEMO.GS_3_7,
  "GS:compare-3": DEMO.GS_5_3,
};
/** Option pictures of an activity (what the child chooses or sorts). */
function optionPictures(a: PilotActivity): string[] {
  switch (a.kind) {
    case "listen_and_choose":
      return a.params.choices.map((c) => c.illustration.mediaId);
    case "sort_by_group":
      return [...a.params.groups, ...a.params.items].map((o) => o.illustration.mediaId);
    case "compare_quantities":
      return a.params.groups.map((g) => g.illustration.mediaId);
    default:
      throw new Error(`no reference fixture uses ${a.kind}`);
  }
}

const allActivities = () => GRADES.flatMap((g) => lessons[g].activities.map((a) => ({ grade: g, a })));
const uses = () => GRADES.flatMap((g) => pilotMediaUses(lessons[g]).map((u) => ({ grade: g, ...u })));
const bbox = (cells: [number, number][]) => {
  const xs = cells.map((c) => c[0]);
  const ys = cells.map((c) => c[1]);
  return { w: Math.max(...xs) - Math.min(...xs) + 1, h: Math.max(...ys) - Math.min(...ys) + 1 };
};
const groupSpecOf = (illustrationId: string) => requestById.get(illustrationId)?.group;

/* ------------------------------------------------------------------ files and envelope */

describe("pilot content files", () => {
  it("contains exactly the three lesson descriptors, their edition-2 sources and the media request index", () => {
    // Phase 07-C decision 13: the derived edition-2 sources of the 2026-09-03 baselines (scripts/v2/september.ts
    // SEPTEMBER_BASELINE_EDITION_2; tests/unit/v2-p07c-baseline-edition2.test.ts) live beside version 1.
    const edition2 = Object.values(FILES).map((f) => f.replace(/\.json$/, "-edition-2.json"));
    expect(readdirSync(path.join(ROOT, PILOT_DIR)).sort()).toEqual([...Object.values(FILES), ...edition2, MEDIA_FILE].sort());
  });

  it("wraps each descriptor in a provisional, unpinned local fixture envelope for its grade", () => {
    for (const g of GRADES) {
      const f = raw[g];
      expect(Object.keys(f).sort(), g).toEqual(["fixture", "grade", "lesson", "mediaPinning", "plannedDate", "provisional"]);
      expect(f.fixture).toBe("teka-v2-pilot-fixture/1");
      expect(f.provisional).toBe(true);
      expect(f.mediaPinning).toBe("unpinned");
      expect(f.grade).toBe(g);
    }
  });

  it("embeds no bytes, digests, URLs, paths or review / approval status anywhere", () => {
    const FORBIDDEN_KEY = /sha256|digest|bytes|base64|data|url|path|src|status|review|approv|score|points|timer|attempt/i;
    for (const doc of [...GRADES.map((g) => raw[g]), media]) {
      walk(doc, (k, v) => {
        if (k !== null) expect(FORBIDDEN_KEY.test(k), `key ${k}`).toBe(false);
        if (typeof v === "string") {
          expect(v, "no data URI / URL").not.toMatch(/:\/\/|^data:|base64,/i);
          expect(v.toLowerCase(), "no approval claim").not.toMatch(/\bapproved\b|\bapprouvé/);
        }
      });
    }
  });

  it("authors every media ref as exactly { mediaId, version } (pinning waits for real bytes)", () => {
    for (const g of GRADES) {
      let refs = 0;
      walk(raw[g].lesson, (_k, v) => {
        if (v && typeof v === "object" && !Array.isArray(v) && "mediaId" in v) {
          refs++;
          expect(Object.keys(v).sort()).toEqual(["mediaId", "version"]);
          expect("version" in v && v.version).toBe(1);
        }
      });
      expect(refs, g).toBe(pilotMediaUses(lessons[g]).length);
    }
  });
});

/* ------------------------------------------------------------------ contract */

describe("pilot descriptors against the teka-v2-pilot/1 contract", () => {
  it("parse with the real pilotLesson schema and round-trip unchanged", () => {
    for (const g of GRADES) {
      const pinned = pinForValidation(raw[g].lesson);
      expect(JSON.parse(JSON.stringify(lessons[g])), g).toEqual(pinned);
      expect(pilotLesson.parse(JSON.parse(JSON.stringify(lessons[g])))).toEqual(lessons[g]);
    }
  });

  it("each lesson serves exactly its one objective with three activities of its mechanic", () => {
    for (const g of GRADES) {
      const l = lessons[g];
      expect(l.titleFr).toBe(EXPECTED[g].titleFr);
      expect(l.objectiveIds).toEqual([EXPECTED[g].objectiveId]);
      expect(l.activities).toHaveLength(3);
      for (const a of l.activities) {
        expect(a.kind).toBe(EXPECTED[g].kind);
        expect(a.objectiveId).toBe(EXPECTED[g].objectiveId);
      }
    }
  });

  it("every activity's designed answer is correct and every other option is a retry", () => {
    for (const { a } of allActivities()) {
      if (a.kind === "listen_and_choose") {
        for (const c of a.params.choices) {
          expect(checkPilotAnswer(a, { kind: a.kind, choiceKey: c.key })).toBe(c.key === a.params.correctKey ? "correct" : "retry");
        }
      } else if (a.kind === "sort_by_group") {
        const right = a.params.items.map((it) => ({ itemKey: it.key, groupKey: it.groupKey }));
        expect(checkPilotAnswer(a, { kind: a.kind, assignments: right })).toBe("correct");
        expect(checkPilotAnswer(a, { kind: a.kind, assignments: [...right].reverse() })).toBe("correct");
        for (let i = 0; i < right.length; i++) {
          const other = a.params.groups.find((gr) => gr.key !== right[i]!.groupKey)!.key;
          const wrong = right.map((r, j) => (j === i ? { ...r, groupKey: other } : r));
          expect(checkPilotAnswer(a, { kind: a.kind, assignments: wrong })).toBe("retry");
        }
      } else if (a.kind === "compare_quantities") {
        const qs = a.params.groups.map((gr) => gr.quantity);
        const want = a.params.target === "most" ? Math.max(...qs) : Math.min(...qs);
        for (const gr of a.params.groups) expect(checkPilotAnswer(a, { kind: a.kind, groupKey: gr.key })).toBe(gr.quantity === want ? "correct" : "retry");
      } else {
        throw new Error(`unexpected activity kind ${a.kind}`);
      }
    }
  });
});

/* ------------------------------------------------------------------ curriculum and calendar */

describe("curriculum and calendar placement", () => {
  const objectives = (readJson("content/v2/foundations/cycle1-objectives.json") as { objectives: { id: string; grade: string; evidence: string; months: Record<string, string>; review: string }[] }).objectives;
  const calendar = readJson("content/v2/foundations/calendar-drc-2026-2027.json") as {
    range: { start: string; end: string };
    eligibleWeekdays: number[];
    holidays: { date: string }[];
    vacations: { start: string; end: string }[];
  };
  const registry = readJson("content/v2/foundations/grade-registry.json") as { grades: { code: string; status: string }[] };

  it("covers each active grade exactly once", () => {
    expect(registry.grades.filter((g) => g.status === "active").map((g) => g.code).sort()).toEqual([...GRADES].sort());
    expect(GRADES.map((g) => raw[g].grade).sort()).toEqual([...GRADES].sort());
  });

  it("each objective exists for that grade, is O-evidence, provisional, and introduced in the planned month", () => {
    for (const g of GRADES) {
      const o = objectives.find((x) => x.id === EXPECTED[g].objectiveId);
      expect(o, g).toBeDefined();
      expect(o!.grade).toBe(g);
      expect(o!.evidence).toBe("O");
      expect(o!.review).toMatch(/^provisional/);
      expect(o!.months.introduce).toBe(yearMonthOf(raw[g].plannedDate));
    }
  });

  it("plans every grade on 2026-09-03, an eligible school day of the DRC 2026-2027 calendar", () => {
    for (const g of GRADES) {
      const d = raw[g].plannedDate;
      expect(d, g).toBe(PLANNED_DATE);
      expect(d >= calendar.range.start && d <= calendar.range.end).toBe(true);
      expect(calendar.eligibleWeekdays).toContain(isoWeekdayOf(d));
      expect(calendar.holidays.map((h) => h.date)).not.toContain(d);
      for (const v of calendar.vacations) expect(d >= v.start && d <= v.end).toBe(false);
    }
    expect(isoWeekdayOf(PLANNED_DATE)).toBe(4); // Thursday
  });
});

/* ------------------------------------------------------------------ authoring rules */

describe("authoring rules shared by the three lessons", () => {
  it("shows each introduction's own worked example: the exact intro picture of every activity", () => {
    const acts = allActivities();
    expect(acts.map(({ grade, a }) => `${grade}:${a.key}`).sort()).toEqual(Object.keys(INTRO_PICTURE).sort());
    for (const { grade, a } of acts) expect(a.introIllustration.mediaId, `${grade}:${a.key}`).toBe(INTRO_PICTURE[`${grade}:${a.key}`]);
    // The garden is only the welcome hero of the very first activity.
    expect(acts.filter(({ a }) => a.introIllustration.mediaId === HERO).map(({ grade, a }) => `${grade}:${a.key}`)).toEqual(["PS:ecoute-pomme"]);
    // A picture is shown, so no intro asks the child to imagine one.
    for (const { a } of acts) expect(a.introFr, a.key).not.toMatch(/\bImagine\b/i);
  });

  it("an intro picture never shows an answer option of its own round", () => {
    for (const { grade, a } of allActivities()) {
      expect(optionPictures(a), `${grade}:${a.key}`).not.toContain(a.introIllustration.mediaId);
    }
  });

  it("parent summary names the practised objective and keeps the home conversation optional", () => {
    for (const g of GRADES) {
      const s = lessons[g].parentSummaryFr;
      expect(s.startsWith("Objectif travaillé :"), g).toBe(true);
      expect(s).toMatch(/Si vous le souhaitez/);
      expect(s.endsWith("C’est facultatif."), g).toBe(true);
    }
  });

  it("feedback is activity-specific: no positive or retry text is reused, and no clip is shared", () => {
    const acts = allActivities().map((x) => x.a);
    expect(new Set(acts.map((a) => a.positiveFr)).size).toBe(acts.length);
    expect(new Set(acts.map((a) => a.retryFr)).size).toBe(acts.length);
    const audio = uses().filter((u) => u.kind === "audio");
    expect(new Set(audio.map((u) => mediaRefKey(u.ref))).size).toBe(audio.length);
  });

  it("names every audio clip MED2-PILOT-VOICE-<GRADE>-<KEY>-<PART> within the 48-char id limit", () => {
    for (const u of uses().filter((x) => x.kind === "audio")) {
      expect(u.ref.mediaId).toBe(`MED2-PILOT-VOICE-${u.grade}-${u.activityKey.toUpperCase()}-${AUDIO_PART[u.role]!.part}`);
      expect(mediaIdSchema.safeParse(u.ref.mediaId).success).toBe(true);
    }
  });

  it("retry feedback, help and prompts never point at a screen position", () => {
    const POSITIONAL = /gauche|droite|en haut|en bas|premi[eè]re image|derni[eè]re image|au milieu/i;
    for (const { a } of allActivities()) for (const t of [a.promptFr, a.helpFr, a.retryFr]) expect(t).not.toMatch(POSITIONAL);
  });
});

/* ------------------------------------------------------------------ PS */

describe("PS LAN.VOC.PS.01 Les mots du jardin", () => {
  const WORDS: Record<string, { labelFr: string; id: string }> = {
    pomme: { labelFr: "la pomme", id: ART.APPLE },
    mangue: { labelFr: "la mangue", id: ART.MANGO },
    feuille: { labelFr: "la feuille", id: ART.LEAF },
    fleur: { labelFr: "la fleur", id: ART.FLOWER },
    panier: { labelFr: "le panier", id: ART.BASKET },
  };
  const acts = lessons.PS.activities.filter((a): a is Extract<PilotActivity, { kind: "listen_and_choose" }> => a.kind === "listen_and_choose");

  it("draws every choice from the five garden words with their fixed picture, and uses all five", () => {
    const used = new Set<string>();
    for (const a of acts) {
      expect(a.params.choices).toHaveLength(3);
      for (const c of a.params.choices) {
        expect(WORDS[c.key], c.key).toBeDefined();
        expect(c.labelFr).toBe(WORDS[c.key]!.labelFr);
        expect(c.illustration.mediaId).toBe(WORDS[c.key]!.id);
        used.add(c.key);
      }
    }
    expect([...used].sort()).toEqual(Object.keys(WORDS).sort());
  });

  it("varies the target word and its position", () => {
    expect(new Set(acts.map((a) => a.params.correctKey)).size).toBe(3);
    expect(new Set(acts.map((a) => a.params.choices.findIndex((c) => c.key === a.params.correctKey))).size).toBe(3);
  });

  it("keeps prompts unambiguous: the prompt names the target only, and fleur / feuille never share a screen", () => {
    for (const a of acts) {
      expect(a.promptFr).toBe(`Touche ${WORDS[a.params.correctKey]!.labelFr}.`);
      const keys = a.params.choices.map((c) => c.key);
      expect(keys.includes("fleur") && keys.includes("feuille"), a.key).toBe(false);
    }
  });

  it("only the first, guided intro names its target; later intros demonstrate with a word not on screen", () => {
    expect(hasWord(acts[0]!.introFr, acts[0]!.params.correctKey)).toBe(true);
    for (const a of acts.slice(1)) {
      for (const c of a.params.choices) expect(hasWord(a.introFr, c.key), `${a.key} intro mentions ${c.key}`).toBe(false);
      expect(Object.keys(WORDS).some((w) => hasWord(a.introFr, w)), `${a.key} intro has a worked example`).toBe(true);
    }
  });
});

/* ------------------------------------------------------------------ MS */

describe("MS LAN.VOC.MS.02 Le panier d’Oka", () => {
  const FRUITS: Record<string, string> = { pomme: ART.APPLE, banane: ART.BANANA, mangue: ART.MANGO };
  const ANIMALS: Record<string, string> = { chat: ART.CAT, oiseau: ART.BIRD, poule: ART.HEN };
  const acts = lessons.MS.activities.filter((a): a is Extract<PilotActivity, { kind: "sort_by_group" }> => a.kind === "sort_by_group");

  it("has 2-3 short rounds with the basket (fruits) and turtle (animals) markers", () => {
    expect(acts.length).toBeGreaterThanOrEqual(2);
    expect(acts.length).toBeLessThanOrEqual(3);
    for (const a of acts) {
      expect(a.params.groups.map((gr) => [gr.key, gr.labelFr, gr.illustration.mediaId])).toEqual([
        ["fruits", "les fruits", ART.BASKET],
        ["animaux", "les animaux", ART.TURTLE],
      ]);
      expect(a.params.items.length).toBeGreaterThanOrEqual(3);
      expect(a.params.items.length).toBeLessThanOrEqual(4);
    }
  });

  it("every item is a fixed fruit or animal picture, never a marker, and each round holds both categories", () => {
    const used = new Set<string>();
    for (const a of acts) {
      for (const it of a.params.items) {
        const id = it.groupKey === "fruits" ? FRUITS[it.key] : ANIMALS[it.key];
        expect(id, `${a.key}:${it.key}`).toBeDefined();
        expect(it.illustration.mediaId).toBe(id);
        expect([ART.BASKET, ART.TURTLE] as string[]).not.toContain(it.illustration.mediaId);
        used.add(it.key);
      }
      expect(new Set(a.params.items.map((it) => it.groupKey))).toEqual(new Set(["fruits", "animaux"]));
    }
    expect([...used].sort()).toEqual([...Object.keys(FRUITS), ...Object.keys(ANIMALS)].sort());
    expect(new Set(acts.map((a) => a.params.items.map((it) => it.key).sort().join())).size).toBe(acts.length);
  });

  it("only the first, guided intro sorts items of its own round; later intros use an item not on screen", () => {
    const all = [...Object.keys(FRUITS), ...Object.keys(ANIMALS)];
    expect(acts[0]!.params.items.some((it) => hasWord(acts[0]!.introFr, it.key))).toBe(true);
    for (const a of acts.slice(1)) {
      for (const it of a.params.items) expect(hasWord(a.introFr, it.key), `${a.key} intro mentions ${it.key}`).toBe(false);
      expect(all.some((w) => hasWord(a.introFr, w)), `${a.key} intro has a worked example`).toBe(true);
    }
  });

  it("the guided grouping board shows exactly the two pairs the intro sorts, never an item the child sorts alone", () => {
    const first = acts[0]!;
    const named = first.params.items.filter((it) => hasWord(first.introFr, it.key)).map((it) => it.key);
    expect(named.sort()).toEqual(["chat", "pomme"]);
    const board = requestById.get(DEMO.MS_GROUPING)!;
    expect(board.usedBy).toEqual([`MS:${first.key}:intro_illustration`]);
    for (const id of [ART.APPLE, ART.BASKET, ART.CAT, ART.TURTLE]) expect(board.contentDetail, id).toContain(id);
    const independent = first.params.items.filter((it) => !named.includes(it.key)).map((it) => it.illustration.mediaId);
    expect(independent.sort()).toEqual([ART.BANANA, ART.BIRD].sort());
    for (const id of [...independent, ART.HEN, ART.MANGO]) expect(board.contentDetail, id).not.toContain(id);
    expect(hasWord(board.altFr!, "pomme") && hasWord(board.altFr!, "panier") && hasWord(board.altFr!, "chat") && hasWord(board.altFr!, "tortue")).toBe(true);
    for (const w of ["banane", "oiseau", "poule", "mangue"]) expect(hasWord(board.altFr!, w), w).toBe(false);
  });

  it("states the reception/classification-only limit to the parent", () => {
    expect(lessons.MS.parentSummaryFr).toMatch(/observe seulement/);
    expect(lessons.MS.parentSummaryFr).toMatch(/pas la parole/);
  });
});

/* ------------------------------------------------------------------ GS */

describe("GS MAT.CARD.GS.01 Les coquillages d’Oka", () => {
  const acts = lessons.GS.activities.filter((a): a is Extract<PilotActivity, { kind: "compare_quantities" }> => a.kind === "compare_quantities");
  const winnerIndex = (a: (typeof acts)[number]) => {
    const qs = a.params.groups.map((g) => g.quantity);
    return qs.indexOf(a.params.target === "most" ? Math.max(...qs) : Math.min(...qs));
  };

  it("has 2-3 rounds asking both most and fewest, quantities 2-8, with different winning positions", () => {
    expect(acts.length).toBeGreaterThanOrEqual(2);
    expect(acts.length).toBeLessThanOrEqual(3);
    expect(new Set(acts.map((a) => a.params.target))).toEqual(new Set(["most", "fewest"]));
    for (const a of acts) for (const g of a.params.groups) expect(g.quantity >= 2 && g.quantity <= 8, `${a.key}:${g.key}`).toBe(true);
    expect(new Set(acts.map(winnerIndex)).size).toBe(acts.length);
  });

  it("every group picture is MED2-PILOT-ART-GROUP-<Q>-<LAYOUT> with Q equal to the group quantity", () => {
    for (const a of acts) {
      for (const g of a.params.groups) {
        const m = GROUP_ID_RE.exec(g.illustration.mediaId);
        expect(m, g.illustration.mediaId).not.toBeNull();
        expect(Number(m![1])).toBe(g.quantity);
        expect(groupSpecOf(g.illustration.mediaId)?.quantity).toBe(g.quantity);
        expect(groupSpecOf(g.illustration.mediaId)?.layout).toBe(m![2]);
      }
    }
  });

  it("configures every group's distribution explicitly, equal to the layout its group id names", () => {
    for (const a of acts) {
      for (const g of a.params.groups) {
        const [, , layout] = GROUP_ID_RE.exec(g.illustration.mediaId)!;
        expect(g.distribution, `${a.key}:${g.key}`).toBe(layout!.toLowerCase());
      }
      // Both distributions in every round, so the space taken is set against the count.
      expect(new Set(a.params.groups.map((g) => g.distribution)), a.key).toEqual(new Set(["compact", "spread"]));
    }
  });

  it("gives a screen-reader user the same comparison: target in the prompt, a distinct count per group", () => {
    const shellAlt = requestById.get(ART.SHELL)!.altFr!;
    for (const a of acts) {
      expect(a.promptFr).toBe(`Touche le groupe qui a ${a.params.target === "most" ? "le plus" : "le moins"} de coquillages.`);
      const described = a.params.groups.map((g) => COPY.quantityDescription(g.quantity, requestById.get(g.illustration.mediaId)!.altFr!));
      expect(new Set(described).size, a.key).toBe(a.params.groups.length);
      a.params.groups.forEach((g, i) => expect(described[i]).toBe(COPY.quantityDescription(g.quantity, shellAlt)));
    }
  });

  it("each intro picture shows exactly the spoken example (counts and spacing), with no count of its round", () => {
    const pairs = (text: string) =>
      [...text.matchAll(/(\p{L}+) coquillages (?:bien |tout )?(écartés|serrés)/giu)].map((m) => {
        const n = Object.entries(NUMBER_WORDS).find(([, w]) => w === m[1]!.toLowerCase());
        return [n ? Number(n[0]) : NaN, m[2] === "serrés" ? "COMPACT" : "SPREAD"] as const;
      });
    for (const a of acts) {
      const m = GS_DEMO_RE.exec(a.introIllustration.mediaId);
      expect(m, a.key).not.toBeNull();
      const shown = [Number(m![1]), Number(m![2])];
      const spoken = pairs(a.introFr);
      expect(spoken.map(([n]) => n), a.key).toEqual(shown);
      const r = requestById.get(a.introIllustration.mediaId)!;
      expect(pairs(r.altFr!), `${a.key} alt`).toEqual(spoken);
      for (const [n, layout] of spoken) expect(r.contentDetail, `${a.key} detail`).toContain(`exactly ${n} shells ${layout}`);
      expect(r.contentDetail).toContain(ART.SHELL);
      expect(r.group, "a worked example is not a group alias").toBeUndefined();
      // No material witness: neither shown count is a group of the round.
      for (const g of a.params.groups) expect(shown, `${a.key}:${g.key}`).not.toContain(g.quantity);
    }
    expect(acts.map((a) => a.introIllustration.mediaId)).toEqual([DEMO.GS_2_4, DEMO.GS_3_7, DEMO.GS_5_3]);
  });

  it("the space a group takes never gives the answer: most is compact, fewest is spread, against the other layout", () => {
    for (const a of acts) {
      const groups = a.params.groups.map((g) => ({ q: g.quantity, spec: groupSpecOf(g.illustration.mediaId)! }));
      const w = groups[winnerIndex(a)]!;
      const losers = groups.filter((_, i) => i !== winnerIndex(a));
      const area = (s: GroupSpec) => bbox(s.cells).w * bbox(s.cells).h;
      if (a.params.target === "most") {
        expect(w.spec.layout, a.key).toBe("COMPACT");
        expect(losers.some((l) => l.spec.layout === "SPREAD" && area(l.spec) > area(w.spec))).toBe(true);
      } else {
        expect(w.spec.layout, a.key).toBe("SPREAD");
        expect(losers.some((l) => l.spec.layout === "COMPACT" && area(l.spec) < area(w.spec))).toBe(true);
      }
    }
  });

  it("labels groups neutrally by order and never names the winning count before the answer", () => {
    const ORDINAL = ["le premier groupe", "le deuxième groupe", "le troisième groupe"];
    for (const a of acts) {
      expect(a.params.groups.map((g) => g.labelFr)).toEqual(ORDINAL.slice(0, a.params.groups.length));
      const win = NUMBER_WORDS[a.params.groups[winnerIndex(a)]!.quantity]!;
      for (const t of [a.introFr, a.promptFr, a.helpFr, a.retryFr]) expect(hasWord(t, win), `${a.key}: "${win}" in "${t}"`).toBe(false);
      expect(hasWord(a.positiveFr, win), `${a.key} positive explains the count`).toBe(true);
    }
  });

  it("each intro is a spoken worked example on quantities that are not the round's own pair", () => {
    for (const a of acts) {
      const spoken = Object.entries(NUMBER_WORDS).filter(([, w]) => hasWord(a.introFr, w)).map(([n]) => Number(n));
      expect(spoken.length, a.key).toBeGreaterThanOrEqual(2);
      const round = a.params.groups.map((g) => g.quantity);
      expect(round.every((q) => spoken.includes(q)), `${a.key} intro repeats the round`).toBe(false);
      expect(a.introFr).toMatch(/serrés/);
      expect(a.introFr).toMatch(/écartés/);
    }
  });
});

/* ------------------------------------------------------------------ media requests */

describe("media request index", () => {
  it("is a provisional request list with unique, valid, version-1 ids", () => {
    expect(media.schema).toBe("teka-v2-pilot-media-requests/1");
    expect(media.provisional).toBe(true);
    expect(Object.keys(media).sort()).toEqual(["groupCanvas", "illustrationStyle", "note", "provisional", "requests", "schema"]);
    expect(requestById.size).toBe(media.requests.length);
    for (const r of media.requests) {
      expect(mediaIdSchema.safeParse(r.mediaId).success, r.mediaId).toBe(true);
      expect(r.version).toBe(1);
    }
    walk(media, (_k, v) => {
      if (typeof v === "string" && v !== media.schema) expect(safeTextIssue(v), v).toBeNull();
    });
  });

  it("requests exactly the media the descriptors use (plus the shell style master), with the kind each use needs", () => {
    const used = new Map<string, string>();
    for (const u of uses()) used.set(u.ref.mediaId, u.kind);
    const requested = media.requests.filter((r) => r.role !== "style-master");
    expect(requested.map((r) => r.mediaId).sort()).toEqual([...used.keys()].sort());
    for (const r of requested) expect(r.kind, r.mediaId).toBe(used.get(r.mediaId));
    expect(media.requests.filter((r) => r.role === "style-master").map((r) => r.mediaId)).toEqual([ART.SHELL]);
  });

  it("records every use (grade:activity:role) and the grade scope it derives", () => {
    for (const r of media.requests) {
      const mine = uses().filter((u) => u.ref.mediaId === r.mediaId);
      expect([...r.usedBy].sort(), r.mediaId).toEqual(mine.map((u) => `${u.grade}:${u.activityKey}:${u.role}`).sort());
      const grades = r.role === "style-master" ? ["GS"] : [...new Set(mine.map((u) => u.grade))].sort();
      expect(r.grades, r.mediaId).toEqual(grades);
    }
  });

  it("only uses the agreed illustration ids", () => {
    const allowed = new Set<string>([HERO, ...Object.values(ART), ...Object.values(DEMO)]);
    for (const r of media.requests.filter((x) => x.kind === "illustration")) expect(allowed.has(r.mediaId) || GROUP_ID_RE.test(r.mediaId), r.mediaId).toBe(true);
  });

  it("gives every audio clip the exact French transcript of the text it voices", () => {
    for (const u of uses().filter((x) => x.kind === "audio")) {
      const r = requestById.get(u.ref.mediaId)!;
      const act = lessons[u.grade].activities.find((a) => a.key === u.activityKey)!;
      expect(r.transcriptFr, u.ref.mediaId).toBe(act[AUDIO_PART[u.role]!.field]);
      expect(audioMedia.shape.transcriptFr.safeParse(r.transcriptFr).success).toBe(true);
      expect(Object.keys(r).sort()).toEqual(["grades", "kind", "mediaId", "transcriptFr", "usedBy", "version"]);
    }
  });

  it("gives every illustration a French alt text valid for the media contract and a content detail", () => {
    for (const r of media.requests.filter((x) => x.kind === "illustration")) {
      expect(illustrationMedia.shape.altFr.safeParse(r.altFr).success, r.mediaId).toBe(true);
      expect((r.contentDetail ?? "").length, r.mediaId).toBeGreaterThan(10);
      expect(r.transcriptFr).toBeUndefined();
    }
  });

  it("makes every group id an alias of the single shell sprite, recording exactly the cells the player renders", () => {
    expect(media.groupCanvas.grid).toBe(QUANTITY_ANCHOR_GRID);
    expect(media.groupCanvas.rule).toMatch(/byte-for-byte the single shell sprite MED2-PILOT-ART-SHELL/);
    const shell = requestById.get(ART.SHELL)!;
    expect(shell.role).toBe("style-master");
    expect(shell.usedBy).toEqual([]);
    expect(shell.group).toBeUndefined();
    const groups = media.requests.filter((r) => GROUP_ID_RE.test(r.mediaId));
    expect(groups.length).toBeGreaterThan(0);
    for (const r of groups) {
      const [, q, layout] = GROUP_ID_RE.exec(r.mediaId)!;
      const distribution = layout!.toLowerCase() as "compact" | "spread";
      const g = r.group!;
      expect(g, r.mediaId).toBeDefined();
      expect(Object.keys(g).sort()).toEqual(["cells", "layout", "quantity", "shellStyle"]);
      expect(g.quantity).toBe(Number(q));
      expect(g.layout).toBe(layout);
      expect(g.shellStyle).toBe(ART.SHELL);
      // The rendered configuration, exactly: these cells are the player's fixed anchors.
      expect(g.cells, r.mediaId).toEqual(distributionCells(distribution, g.quantity));
      expect(distributionAnchors(distribution, g.quantity)).toHaveLength(g.quantity);
      // One identical asset: the shell's own alt text and an alias brief naming the configuration.
      expect(r.altFr, r.mediaId).toBe(shell.altFr);
      expect(r.contentDetail).toContain(`Alias of ${ART.SHELL}: deliver the identical single-shell asset (same bytes, same digest)`);
      expect(r.contentDetail).toContain(`(quantity ${g.quantity}, distribution ${distribution})`);
      // Every use is a compare group whose descriptor configures the same quantity and distribution.
      for (const tag of r.usedBy) {
        const [grade, key, role, groupKey] = tag.split(":");
        expect(role, tag).toBe("group");
        const act = lessons[grade as Grade].activities.find((a) => a.key === key)!;
        const group = act.kind === "compare_quantities" ? act.params.groups.find((x) => x.key === groupKey) : undefined;
        expect(group, tag).toBeDefined();
        expect([group!.quantity, group!.distribution], tag).toEqual([g.quantity, distribution]);
      }
    }
  });
});

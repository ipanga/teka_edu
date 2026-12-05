/**
 * Phase 04 additive pilot kinds: descriptor bounds, answer checking, pure reducers, the server
 * snapshot transitions and the neutral guided-practice markup. Fictional fixtures; no network or bytes.
 */
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { buildAnswer, buildReducer, initialBuildState } from "@/components/v2/pilot/buildState";
import { COPY } from "@/components/v2/pilot/copy";
import { orderAnswer, orderReducer } from "@/components/v2/pilot/orderState";
import { PilotPlayer } from "@/components/v2/pilot/PilotPlayer";
import { applyPilotTransition, initialPilotSnapshot } from "@/components/v2/pilot/transitions";
import type { PilotPlayerLesson, PilotRunSnapshot, PilotTransition } from "@/components/v2/pilot/types";
import { checkPilotAnswer, pilotActivity, pilotLesson, pilotMediaUses } from "@/shared/contracts/v2/pilot";

const digests = new Map<string, string>();
const ref = (id: string) => {
  if (!digests.has(id)) digests.set(id, (digests.size + 1).toString(16).padStart(64, "0"));
  return { mediaId: `MED2-${id}`, version: 1, sha256: digests.get(id)! };
};
const option = (key: string) => ({ key, labelFr: `image ${key}`, illustration: ref(key.toUpperCase()) });
const common = (p: string) => ({
  objectiveId: "MAT.NUM.PS.01",
  introFr: "Regarde l’exemple.",
  introAudio: ref(`${p}-INTRO`),
  introIllustration: ref(`${p}-DEMO`),
  promptFr: "À toi de jouer.",
  promptAudio: ref(`${p}-PROMPT`),
  helpFr: "Écoute encore.",
  helpAudio: ref(`${p}-HELP`),
  positiveFr: "Merci d’avoir joué.",
  positiveAudio: ref(`${p}-FIN`),
  retryFr: "Essayons encore.",
  retryAudio: ref(`${p}-ENCORE`),
});

const ORDER = {
  key: "ordre",
  kind: "order_sequence",
  ...common("O"),
  params: { items: [option("graine"), option("pousse"), option("fleur")], startOrder: ["fleur", "graine", "pousse"] },
};
const BUILD = {
  key: "panier",
  kind: "build_collection",
  ...common("B"),
  params: {
    token: { labelFr: "une graine", illustration: ref("JETON") },
    supply: 5,
    targets: [
      { ...option("bol"), count: 2 },
      { ...option("pot"), count: 1 },
    ],
    showNumbers: false,
  },
};
const EQUAL = {
  key: "autant",
  kind: "match_equal_sets",
  ...common("E"),
  params: {
    model: { ...option("modele"), quantity: 3, distribution: "compact" },
    groups: [
      { ...option("gauche"), quantity: 3, distribution: "spread" },
      { ...option("droite"), quantity: 5 },
    ],
  },
};
const GUIDED = {
  key: "ensemble",
  kind: "guided_practice",
  ...common("G"),
  params: { steps: [option("sauter")], adultPromptFr: "Faites le geste ensemble." },
};

const [order, build, equal, guided] = [ORDER, BUILD, EQUAL, GUIDED].map((a) => pilotActivity.parse(a));
const accepts = (base: { params: object }, params: object) => pilotActivity.safeParse({ ...base, params: { ...base.params, ...params } }).success;

describe("additive descriptors", () => {
  it("order_sequence: 3-5 items and an unsolved exact permutation to start from", () => {
    expect(accepts(ORDER, { startOrder: ["graine", "pousse", "fleur"] })).toBe(false);
    expect(accepts(ORDER, { startOrder: ["fleur", "fleur", "graine"] })).toBe(false);
    expect(accepts(ORDER, { startOrder: ["fleur", "graine", "inconnu"] })).toBe(false);
    expect(accepts(ORDER, { items: ORDER.params.items.slice(0, 2), startOrder: ["pousse", "graine"] })).toBe(false);
  });

  it("build_collection: bounded counts, enough supply that does not give the answer, unique places", () => {
    expect(accepts(BUILD, { supply: 2 })).toBe(false);
    expect(accepts(BUILD, { supply: 13 })).toBe(false);
    expect(accepts(BUILD, { targets: [{ ...option("bol"), count: 5 }] })).toBe(false);
    expect(accepts(BUILD, { targets: [{ ...option("bol"), count: 0 }] })).toBe(false);
    expect(accepts(BUILD, { targets: [BUILD.params.targets[0], BUILD.params.targets[0]] })).toBe(false);
  });

  it("match_equal_sets: exactly one option as many as the model, in another layout", () => {
    const [match, other] = EQUAL.params.groups;
    expect(accepts(EQUAL, { groups: [{ ...match, quantity: 4 }, other] })).toBe(false);
    expect(accepts(EQUAL, { groups: [match, { ...other, quantity: 3 }] })).toBe(false);
    expect(accepts(EQUAL, { groups: [{ ...match, distribution: "compact" }, other] })).toBe(false);
  });

  it("collects every picture with its role", () => {
    const roles = pilotMediaUses({ activities: [order!, build!, equal!, guided!] })
      .filter((u) => !/^(intro|prompt|help|positive|retry)_/.test(u.role))
      .map((u) => u.role);
    expect(roles).toEqual(["item:graine", "item:pousse", "item:fleur", "token", "target:bol", "target:pot", "model", "group:gauche", "group:droite", "item:sauter"]);
  });
});

describe("answers", () => {
  it("order_sequence: exact order; duplicates, gaps and unknown keys are invalid", () => {
    const check = (orderedKeys: string[]) => checkPilotAnswer(order!, { kind: "order_sequence", orderedKeys });
    expect(check(["graine", "pousse", "fleur"])).toBe("correct");
    expect(check(["pousse", "graine", "fleur"])).toBe("retry");
    expect(check(["graine", "graine", "fleur"])).toBe("invalid");
    expect(check(["graine", "pousse"])).toBe("invalid");
    expect(check(["graine", "pousse", "inconnu"])).toBe("invalid");
  });

  it("build_collection: exact counts per place; duplicates, missing, unknown and out-of-range are invalid", () => {
    const check = (...cs: [string, number][]) => checkPilotAnswer(build!, { kind: "build_collection", counts: cs.map(([targetKey, count]) => ({ targetKey, count })) });
    expect(check(["pot", 1], ["bol", 2])).toBe("correct");
    expect(check(["bol", 1], ["pot", 2])).toBe("retry");
    expect(check(["bol", 0], ["pot", 0])).toBe("retry");
    expect(check(["bol", 2], ["bol", 2])).toBe("invalid");
    expect(check(["bol", 2])).toBe("invalid");
    expect(check(["bol", 2], ["sac", 1])).toBe("invalid");
    expect(check(["bol", -1], ["pot", 1])).toBe("invalid");
    expect(check(["bol", 1.5], ["pot", 1])).toBe("invalid");
    expect(check(["bol", 5], ["pot", 1])).toBe("invalid"); // more than the supply
  });

  it("match_equal_sets and guided_practice", () => {
    expect(checkPilotAnswer(equal!, { kind: "match_equal_sets", groupKey: "gauche" })).toBe("correct");
    expect(checkPilotAnswer(equal!, { kind: "match_equal_sets", groupKey: "droite" })).toBe("retry");
    expect(checkPilotAnswer(equal!, { kind: "match_equal_sets", groupKey: "modele" })).toBe("invalid");
    expect(checkPilotAnswer(guided!, { kind: "guided_practice", done: true })).toBe("correct");
    expect(checkPilotAnswer(guided!, { kind: "guided_practice", done: false })).toBe("invalid");
    expect(checkPilotAnswer(guided!, { kind: "guided_practice", done: true, score: 1 })).toBe("invalid");
  });
});

describe("local state", () => {
  it("order: place once, remove, undo, answer only when complete", () => {
    let s = orderReducer([], { type: "place", itemKey: "fleur" });
    expect(orderReducer(s, { type: "place", itemKey: "fleur" })).toBe(s);
    s = orderReducer(s, { type: "place", itemKey: "graine" });
    expect(orderReducer(s, { type: "remove", itemKey: "fleur" })).toEqual(["graine"]);
    expect(orderReducer(s, { type: "undo" })).toEqual(["fleur"]);
    expect(orderAnswer(s, 3)).toBeNull();
  });

  it("build: never above the supply or below zero", () => {
    let s = initialBuildState(["bol", "pot"]);
    expect(buildReducer(s, { type: "remove", targetKey: "bol", supply: 1 })).toBe(s);
    s = buildReducer(s, { type: "add", targetKey: "bol", supply: 1 });
    expect(buildReducer(s, { type: "add", targetKey: "pot", supply: 1 })).toBe(s);
    expect(buildAnswer(s)).toEqual({ kind: "build_collection", counts: [{ targetKey: "bol", count: 1 }, { targetKey: "pot", count: 0 }] });
  });
});

describe("server snapshot and player markup", () => {
  const content = pilotLesson.parse({
    schema: "teka-v2-pilot/1",
    titleFr: "Jouer ensemble",
    parentSummaryFr: "Votre enfant joue avec vous.",
    objectiveIds: ["MAT.NUM.PS.01"],
    activities: [GUIDED, BUILD],
  });
  const lesson: PilotPlayerLesson = { lessonId: "LSN2-PS-9099", version: 1, content };
  const step = (s: PilotRunSnapshot, transition: PilotTransition) => {
    const out = applyPilotTransition(lesson, s, { key: s.key, revision: s.revision, sequence: s.sequence + 1, transition });
    if (out.status !== "applied") throw new Error(out.status);
    return out.snapshot;
  };
  const render = (snapshot: PilotRunSnapshot) =>
    renderToStaticMarkup(createElement(PilotPlayer, { lesson, snapshot, media: { illustrations: {}, audio: {} }, onTransition: () => new Promise<never>(() => {}) }));
  const practice = step(initialPilotSnapshot("run-1", lesson), { type: "start", activityKey: "ensemble" });
  const done = step(practice, { type: "answer", activityKey: "ensemble", answer: { kind: "guided_practice", done: true } });

  it("guided_practice uses solved / advance as acknowledgement only", () => {
    expect(done).toMatchObject({ stage: "solved", lastResult: "correct" });
    expect(step(done, { type: "advance", activityKey: "ensemble" })).toMatchObject({ stage: "intro", activityIndex: 1 });
  });

  it("guided feedback is neutral: no praise, retry or error wording", () => {
    expect(render(practice)).toContain(COPY.guidedDone);
    const html = render(done);
    expect(html).toContain("C’est fait");
    for (const word of [COPY.feedbackPositiveHeading, COPY.feedbackRetryHeading, COPY.feedbackInvalidHeading]) expect(html).not.toContain(word);
  });

  it("build_collection draws no number unless the lesson allows it", () => {
    const s = step(step(done, { type: "advance", activityKey: "ensemble" }), { type: "start", activityKey: "panier" });
    expect(render(s)).not.toContain("data-count");
  });
});

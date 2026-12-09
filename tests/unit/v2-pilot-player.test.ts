/**
 * TEKA-V2-P03 child player: pure modules (transitions, quantity layout, audio channel, sort state)
 * and server-rendered markup of the player (French copy, roles, aria state, no autoplay).
 * Fictional fixtures; no database, network, browser or media bytes.
 */
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { createPilotAudioController, type PilotAudioElement } from "@/components/v2/pilot/audio";
import { COPY } from "@/components/v2/pilot/copy";
import {
  QUANTITY_ANCHOR_GRID,
  QUANTITY_ANCHOR_STEP,
  QUANTITY_CANVAS,
  QUANTITY_ITEM_SIZE,
  QUANTITY_SAFE_MARGIN,
  distributionAnchors,
  distributionCells,
  distributionLayout,
  groupLayout,
  quantityLayout,
  type QuantityAnchor,
} from "@/components/v2/pilot/layout";
import { PilotPlayer } from "@/components/v2/pilot/PilotPlayer";
import { isNewerSnapshot, isSnapshotCoherent } from "@/components/v2/pilot/snapshot";
import { initialSortState, sortAnswer, sortReducer, unplacedItems } from "@/components/v2/pilot/sortState";
import { applyPilotTransition, initialPilotSnapshot } from "@/components/v2/pilot/transitions";
import type { PilotMediaAssets, PilotPlayerLesson, PilotRunSnapshot, PilotTransition, PilotTransitionRequest } from "@/components/v2/pilot/types";
import { mediaRefKey } from "@/shared/contracts/v2/media";
import { pilotLesson, pilotMediaUses } from "@/shared/contracts/v2/pilot";

/* ------------------------------------------------------------------ fixtures */

const digests = new Map<string, string>();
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

const CONTENT = pilotLesson.parse({
  schema: "teka-v2-pilot/1",
  titleFr: "Les animaux, les fruits et les balles",
  parentSummaryFr: "Votre enfant écoute, choisit, range et compare. Laissez-le essayer, puis aidez-le avec la consigne.",
  objectiveIds: ["LAN.VOC.PS.01", "MAT.TRI.PS.01", "MAT.NUM.PS.01"],
  activities: [
    {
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
    },
    {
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
    },
    {
      key: "plus-de-balles",
      kind: "compare_quantities",
      objectiveId: "MAT.NUM.PS.01",
      ...renderer("A3", "Montre-moi le panier qui a le plus de balles."),
      params: {
        target: "most",
        groups: [
          { key: "panier-a", labelFr: "le panier jaune", illustration: ref("BALLES-2"), quantity: 2, distribution: "spread" },
          { key: "panier-b", labelFr: "le panier vert", illustration: ref("BALLES-5"), quantity: 5, distribution: "compact" },
        ],
      },
    },
  ],
});

const LESSON: PilotPlayerLesson = { lessonId: "LES2-PILOT-1", version: 3, content: CONTENT };

/** Every media use resolved to a same-origin fictional URL. */
const MEDIA: PilotMediaAssets = (() => {
  const illustrations: Record<string, PilotMediaAssets["illustrations"][string]> = {};
  const audio: Record<string, PilotMediaAssets["audio"][string]> = {};
  for (const u of pilotMediaUses(CONTENT)) {
    const k = mediaRefKey(u.ref);
    if (u.kind === "audio") audio[k] = { src: `/media/v2/audio/${u.ref.sha256}.ogg`, transcriptFr: `Transcription ${u.ref.mediaId}` };
    else illustrations[k] = { src: `/media/v2/illustrations/${u.ref.sha256}.webp`, altFr: `Dessin ${u.ref.mediaId}`, widthPx: 512, heightPx: 512 };
  }
  return { illustrations, audio };
})();

const fresh = () => initialPilotSnapshot("run-1", LESSON);
const req = (s: PilotRunSnapshot, transition: PilotTransition): PilotTransitionRequest => ({ key: s.key, revision: s.revision, sequence: s.sequence + 1, transition });

function step(s: PilotRunSnapshot, t: PilotTransition): PilotRunSnapshot {
  const out = applyPilotTransition(LESSON, s, req(s, t));
  if (out.status !== "applied") throw new Error(`not applied: ${out.status}`);
  return out.snapshot;
}

/* ------------------------------------------------------------------ transitions */

describe("reference transitions", () => {
  it("walks the whole lesson: intro → practice → retry → solved → … → complete", () => {
    let s = fresh();
    expect(isSnapshotCoherent(CONTENT, s)).toBe(true);
    s = step(s, { type: "start", activityKey: "ecoute-chat" });
    expect(s).toMatchObject({ stage: "practice", lastResult: null, revision: 2, sequence: 1, transition: "start" });
    s = step(s, { type: "answer", activityKey: "ecoute-chat", answer: { kind: "listen_and_choose", choiceKey: "chien" } });
    expect(s).toMatchObject({ stage: "practice", lastResult: "retry" });
    s = step(s, { type: "answer", activityKey: "ecoute-chat", answer: { kind: "listen_and_choose", choiceKey: "chat" } });
    expect(s).toMatchObject({ stage: "solved", lastResult: "correct" });
    s = step(s, { type: "advance", activityKey: "ecoute-chat" });
    expect(s).toMatchObject({ stage: "intro", activityIndex: 1, lastResult: null });

    s = step(s, { type: "start", activityKey: "range-fruits-legumes" });
    s = step(s, {
      type: "answer",
      activityKey: "range-fruits-legumes",
      answer: {
        kind: "sort_by_group",
        assignments: [
          { itemKey: "pomme", groupKey: "fruits" },
          { itemKey: "banane", groupKey: "fruits" },
          { itemKey: "carotte", groupKey: "legumes" },
        ],
      },
    });
    expect(s.stage).toBe("solved");
    s = step(s, { type: "advance", activityKey: "range-fruits-legumes" });
    s = step(s, { type: "start", activityKey: "plus-de-balles" });
    s = step(s, { type: "answer", activityKey: "plus-de-balles", answer: { kind: "compare_quantities", groupKey: "panier-b" } });
    s = step(s, { type: "advance", activityKey: "plus-de-balles" });
    expect(s).toMatchObject({ stage: "complete", activityIndex: 3, lastResult: null, transition: "advance" });
    expect(isSnapshotCoherent(CONTENT, s)).toBe(true);
  });

  it("records a malformed answer as invalid without advancing", () => {
    const s = step(fresh(), { type: "start", activityKey: "ecoute-chat" });
    const out = applyPilotTransition(LESSON, s, req(s, { type: "answer", activityKey: "ecoute-chat", answer: { kind: "compare_quantities", groupKey: "chat" } }));
    expect(out.status).toBe("applied");
    expect(out.status === "applied" && out.snapshot).toMatchObject({ stage: "practice", lastResult: "invalid" });
  });

  it("answers conflict (with the current snapshot) to stale, foreign, out-of-order and wrong-stage requests", () => {
    const s = fresh();
    const start: PilotTransition = { type: "start", activityKey: "ecoute-chat" };
    const cases: PilotTransitionRequest[] = [
      { ...req(s, start), revision: 0 },
      { ...req(s, start), sequence: 5 },
      { ...req(s, start), key: "run-2" },
      req(s, { type: "start", activityKey: "plus-de-balles" }),
      req(s, { type: "advance", activityKey: "ecoute-chat" }),
      req(s, { type: "answer", activityKey: "ecoute-chat", answer: { kind: "listen_and_choose", choiceKey: "chat" } }),
    ];
    for (const r of cases) expect(applyPilotTransition(LESSON, s, r)).toEqual({ status: "conflict", snapshot: s });
  });

  it("refuses a run pinned to another lesson version", () => {
    const s = { ...fresh(), lessonVersion: 2 };
    expect(applyPilotTransition(LESSON, s, req(s, { type: "start", activityKey: "ecoute-chat" })).status).toBe("conflict");
  });

  it("answers an identical resend with the stored snapshot instead of applying it twice", () => {
    const s0 = fresh();
    const r = req(s0, { type: "start", activityKey: "ecoute-chat" });
    const out = applyPilotTransition(LESSON, s0, r);
    if (out.status !== "applied") throw new Error("expected applied");
    const again = applyPilotTransition(LESSON, out.snapshot, r, r);
    expect(again).toEqual({ status: "applied", snapshot: out.snapshot });
    // Without the stored previous request it is a stale revision: conflict, never a second apply.
    expect(applyPilotTransition(LESSON, out.snapshot, r).status).toBe("conflict");
  });

  it("skip (TEKA-V2-P07D, audio unavailable): a judged activity in practice is passed WITHOUT a result; refused anywhere else", () => {
    const skip = (key: string): PilotTransition => ({ type: "skip", activityKey: key, reason: "audio_unavailable" });
    const intro = fresh();
    // Not on the introduction, not on another activity, not with another reason.
    expect(applyPilotTransition(LESSON, intro, req(intro, skip("ecoute-chat"))).status).toBe("conflict");
    const practice = step(intro, { type: "start", activityKey: "ecoute-chat" });
    expect(applyPilotTransition(LESSON, practice, req(practice, skip("plus-de-balles"))).status).toBe("conflict");
    const forged = { type: "skip", activityKey: "ecoute-chat", reason: "bored" } as unknown as PilotTransition;
    expect(applyPilotTransition(LESSON, practice, req(practice, forged)).status).toBe("conflict");
    // Practice (also after a retry): the next introduction, no result, never "correct".
    const retried = step(practice, { type: "answer", activityKey: "ecoute-chat", answer: { kind: "listen_and_choose", choiceKey: "vache" } });
    const next = step(retried, skip("ecoute-chat"));
    expect(next).toMatchObject({ activityIndex: 1, stage: "intro", lastResult: null, transition: "skip", revision: retried.revision + 1 });
    // A solved activity was already answered: it cannot be skipped.
    const solved = step(practice, { type: "answer", activityKey: "ecoute-chat", answer: { kind: "listen_and_choose", choiceKey: "chat" } });
    expect(applyPilotTransition(LESSON, solved, req(solved, skip("ecoute-chat"))).status).toBe("conflict");
    // TEKA-V2-P07D.1: only an AUDIO-DEPENDENT activity can be skipped; the compare activity (MAT.NUM) is visual.
    const last = atCompare();
    expect(applyPilotTransition(LESSON, last, req(last, skip("plus-de-balles"))).status).toBe("conflict");
    // Skipping the last activity completes the run (same lesson with an audio-dependent objective on the last activity).
    const listening: PilotPlayerLesson = {
      ...LESSON,
      content: { ...CONTENT, activities: CONTENT.activities.map((a) => (a.key === "plus-de-balles" ? { ...a, objectiveId: "LAN.VOC.PS.02" } : a)) },
    };
    const skipOut = applyPilotTransition(listening, last, req(last, skip("plus-de-balles")));
    if (skipOut.status !== "applied") throw new Error("expected applied");
    expect(skipOut.snapshot).toMatchObject({ stage: "complete", activityIndex: 3, lastResult: null });
    // 07-D review MINOR-2: the snapshot itself lists the skipped keys and carries them through later transitions, so the
    // « non évaluée » marks survive a reload or a resume.
    expect(next.notAssessed).toEqual(["ecoute-chat"]);
    const later = step(next, { type: "start", activityKey: LESSON.content.activities[1]!.key });
    expect(later.notAssessed).toEqual(["ecoute-chat"]);
    const both = applyPilotTransition(listening, { ...last, notAssessed: ["ecoute-chat"] }, req(last, skip("plus-de-balles")));
    expect(both.status === "applied" ? both.snapshot.notAssessed : null).toEqual(["ecoute-chat", "plus-de-balles"]);
    expect(practice.notAssessed).toBeUndefined();
  });

  it("detects incoherent snapshots and orders snapshots by run key then revision", () => {
    expect(isSnapshotCoherent(CONTENT, { ...fresh(), stage: "solved" })).toBe(false);
    expect(isSnapshotCoherent(CONTENT, { ...fresh(), activityIndex: 3 })).toBe(false);
    expect(isSnapshotCoherent(CONTENT, { ...fresh(), stage: "complete", activityIndex: 2 })).toBe(false);
    expect(isSnapshotCoherent(CONTENT, { ...fresh(), stage: "practice", lastResult: "correct" })).toBe(false);
    const s = fresh();
    expect(isNewerSnapshot({ ...s, revision: 2 }, s)).toBe(true);
    expect(isNewerSnapshot(s, { ...s, revision: 2 })).toBe(false);
    expect(isNewerSnapshot({ ...s, key: "run-2" }, s)).toBe(true);
  });
});

/* ------------------------------------------------------------------ quantity layout */

describe("quantityLayout", () => {
  it("is deterministic, in-canvas and overlap-free for every quantity", () => {
    for (let q = 1; q <= 10; q++) {
      const a = quantityLayout("plus-de-balles:panier-a", q);
      expect(a).toEqual(quantityLayout("plus-de-balles:panier-a", q));
      expect(a).toHaveLength(q);
      for (const p of a) {
        expect(p.x).toBeGreaterThanOrEqual(0);
        expect(p.y).toBeGreaterThanOrEqual(0);
        expect(p.x + QUANTITY_ITEM_SIZE).toBeLessThanOrEqual(QUANTITY_CANVAS);
        expect(p.y + QUANTITY_ITEM_SIZE).toBeLessThanOrEqual(QUANTITY_CANVAS);
      }
      for (let i = 0; i < a.length; i++)
        for (let j = i + 1; j < a.length; j++) {
          const overlapX = Math.abs(a[i]!.x - a[j]!.x) < QUANTITY_ITEM_SIZE;
          const overlapY = Math.abs(a[i]!.y - a[j]!.y) < QUANTITY_ITEM_SIZE;
          expect(overlapX && overlapY).toBe(false);
        }
    }
  });

  it("varies the arrangement between groups (no shared row or shape cue)", () => {
    const a = quantityLayout("plus-de-balles:panier-a", 5);
    const b = quantityLayout("plus-de-balles:panier-b", 5);
    expect(a).not.toEqual(b);
  });

  it("refuses quantities outside the contract", () => {
    expect(() => quantityLayout("x", 0)).toThrow(RangeError);
    expect(() => quantityLayout("x", 11)).toThrow(RangeError);
    expect(() => quantityLayout("x", 2.5)).toThrow(RangeError);
  });
});

describe("distributionLayout (configured compact / spread)", () => {
  const DISTRIBUTIONS = ["compact", "spread"] as const;
  const QS = Array.from({ length: 10 }, (_, i) => i + 1);
  const dist = (a: QuantityAnchor, b: QuantityAnchor) => Math.hypot(a.cx - b.cx, a.cy - b.cy);
  const nearest = (as: QuantityAnchor[], i: number) => Math.min(...as.filter((_, j) => j !== i).map((b) => dist(as[i]!, b)));
  const bboxArea = (as: QuantityAnchor[]) => {
    const xs = as.map((a) => a.cx);
    const ys = as.map((a) => a.cy);
    return (Math.max(...xs) - Math.min(...xs) + QUANTITY_ITEM_SIZE) * (Math.max(...ys) - Math.min(...ys) + QUANTITY_ITEM_SIZE);
  };

  it("is fixed (no seed, no hash): the same quantity and distribution always give the same anchors", () => {
    for (const d of DISTRIBUTIONS) for (const q of QS) expect(distributionAnchors(d, q)).toEqual(distributionAnchors(d, q));
    expect(groupLayout("act-1:groupe-1", { quantity: 5, distribution: "compact" })).toEqual(groupLayout("autre:groupe-9", { quantity: 5, distribution: "compact" }));
    expect(groupLayout("act-1:groupe-1", { quantity: 5, distribution: "spread" })).toEqual(distributionLayout("spread", 5));
    // Without a configured distribution the seeded fallback still applies.
    expect(groupLayout("act-1:groupe-1", { quantity: 5 })).toEqual(quantityLayout("act-1:groupe-1", 5));
  });

  it("places exactly `quantity` items at distinct anchors, inside the safe margin, without overlap", () => {
    for (const d of DISTRIBUTIONS)
      for (const q of QS) {
        const anchors = distributionAnchors(d, q);
        const boxes = distributionLayout(d, q);
        expect(anchors, `${d} ${q}`).toHaveLength(q);
        expect(new Set(anchors.map((a) => `${a.cx},${a.cy}`)).size, `${d} ${q} distinct`).toBe(q);
        boxes.forEach((p, i) => {
          expect(p.x).toBeCloseTo(anchors[i]!.cx - QUANTITY_ITEM_SIZE / 2, 5);
          expect(p.x, `${d} ${q}`).toBeGreaterThanOrEqual(QUANTITY_SAFE_MARGIN);
          expect(p.y, `${d} ${q}`).toBeGreaterThanOrEqual(QUANTITY_SAFE_MARGIN);
          expect(p.x + QUANTITY_ITEM_SIZE, `${d} ${q}`).toBeLessThanOrEqual(QUANTITY_CANVAS - QUANTITY_SAFE_MARGIN);
          expect(p.y + QUANTITY_ITEM_SIZE, `${d} ${q}`).toBeLessThanOrEqual(QUANTITY_CANVAS - QUANTITY_SAFE_MARGIN);
        });
        for (let i = 0; i < boxes.length; i++)
          for (let j = i + 1; j < boxes.length; j++) {
            const overlapX = Math.abs(boxes[i]!.x - boxes[j]!.x) < QUANTITY_ITEM_SIZE;
            const overlapY = Math.abs(boxes[i]!.y - boxes[j]!.y) < QUANTITY_ITEM_SIZE;
            expect(overlapX && overlapY, `${d} ${q}: ${i} / ${j}`).toBe(false);
          }
        // Reading order: top to bottom, then left to right.
        expect([...anchors].sort((a, b) => a.cy - b.cy || a.cx - b.cx)).toEqual(anchors);
      }
  });

  it("compact is a centred tight cluster; spread is clearly sparser and covers more of the canvas", () => {
    for (const q of QS) {
      const c = distributionAnchors("compact", q);
      const s = distributionAnchors("spread", q);
      const cx = c.map((a) => a.cx);
      const cy = c.map((a) => a.cy);
      expect((Math.min(...cx) + Math.max(...cx)) / 2, `compact ${q} centred x`).toBeCloseTo(QUANTITY_CANVAS / 2, 5);
      expect((Math.min(...cy) + Math.max(...cy)) / 2, `compact ${q} centred y`).toBeCloseTo(QUANTITY_CANVAS / 2, 5);
      if (q === 1) {
        expect(c).toEqual(s); // one item: the canvas centre either way
        continue;
      }
      // Every compact item touches the cluster (a neighbour within 23 units); spread items are never closer than 28.
      for (let i = 0; i < q; i++) expect(nearest(c, i), `compact ${q}`).toBeLessThanOrEqual(23);
      for (let i = 0; i < q; i++) expect(nearest(s, i), `spread ${q}`).toBeGreaterThanOrEqual(28);
      expect(bboxArea(s), `spread ${q} covers more`).toBeGreaterThan(1.5 * bboxArea(c));
    }
  });

  it("anchors are integer cells of the 40 x 40 grid (the cells the media request index records)", () => {
    expect(QUANTITY_ANCHOR_GRID * QUANTITY_ANCHOR_STEP).toBe(QUANTITY_CANVAS);
    for (const d of DISTRIBUTIONS)
      for (const q of QS) {
        const cells = distributionCells(d, q);
        expect(cells.map(([x, y]) => ({ cx: x * QUANTITY_ANCHOR_STEP, cy: y * QUANTITY_ANCHOR_STEP }))).toEqual(distributionAnchors(d, q));
        for (const [x, y] of cells) expect(Number.isInteger(x) && Number.isInteger(y) && x >= 0 && y >= 0 && x < QUANTITY_ANCHOR_GRID && y < QUANTITY_ANCHOR_GRID).toBe(true);
      }
  });

  it("refuses quantities and distributions outside the contract", () => {
    for (const q of [0, 11, 2.5]) expect(() => distributionLayout("compact", q)).toThrow(RangeError);
    expect(() => distributionLayout("random" as "compact", 3)).toThrow(RangeError);
  });
});

/* ------------------------------------------------------------------ audio channel */

class FakeAudio implements PilotAudioElement {
  src = "";
  currentTime = 0;
  preload = "";
  paused = true;
  loads = 0;
  pending: { resolve: () => void; reject: (e: unknown) => void }[] = [];
  private listeners = new Map<string, Set<() => void>>();
  play() {
    this.paused = false;
    return new Promise<void>((resolve, reject) => this.pending.push({ resolve, reject }));
  }
  pause() {
    this.paused = true;
  }
  load() {
    this.loads++;
  }
  removeAttribute(name: string) {
    if (name === "src") this.src = "";
  }
  addEventListener(type: string, fn: () => void) {
    if (!this.listeners.has(type)) this.listeners.set(type, new Set());
    this.listeners.get(type)!.add(fn);
  }
  removeEventListener(type: string, fn: () => void) {
    this.listeners.get(type)?.delete(fn);
  }
  emit(type: string) {
    for (const fn of this.listeners.get(type) ?? []) fn();
  }
  listenerCount() {
    let n = 0;
    for (const s of this.listeners.values()) n += s.size;
    return n;
  }
}

const domError = (name: string) => Object.assign(new Error(name), { name });

describe("single-channel audio controller", () => {
  const setup = () => {
    const el = new FakeAudio();
    let created = 0;
    // No automatic reload and no real timer here: the recovery state machine has its own suite
    // (v2-pilot-audio-recovery.test.ts); without a retry budget a failure is the final "error" at once.
    const audio = createPilotAudioController(
      () => {
        created++;
        return el;
      },
      { maxRetries: 0, timers: { setTimeout: () => 0, clearTimeout: () => undefined } },
    );
    return { el, audio, created: () => created };
  };

  it("creates the element lazily, plays, and returns to idle at the end", async () => {
    const { el, audio, created } = setup();
    expect(created()).toBe(0);
    const p = audio.play("prompt:a", "/a.ogg");
    expect(created()).toBe(1);
    expect(audio.getState()).toEqual({ clipId: "prompt:a", status: "loading" });
    el.pending[0]!.resolve();
    await p;
    expect(audio.getState()).toEqual({ clipId: "prompt:a", status: "playing" });
    el.emit("ended");
    // TEKA-V2-P07D.1: the idle state after a clip played to its end names that clip (heard).
    expect(audio.getState()).toEqual({ clipId: null, status: "idle", ended: "prompt:a" });
  });

  it("a new clip cancels the previous one; the old clip's late failure is ignored", async () => {
    const { el, audio } = setup();
    const first = audio.play("intro:a", "/intro.ogg");
    const second = audio.play("prompt:a", "/prompt.ogg");
    expect(el.src).toBe("/prompt.ogg");
    el.pending[0]!.reject(domError("AbortError"));
    el.pending[1]!.resolve();
    await Promise.all([first, second]);
    expect(audio.getState()).toEqual({ clipId: "prompt:a", status: "playing" });
  });

  it("reports a refused autoplay as blocked and a playback failure as error", async () => {
    const { el, audio } = setup();
    const p = audio.play("intro:a", "/intro.ogg");
    el.pending[0]!.reject(domError("NotAllowedError"));
    await p;
    expect(audio.getState()).toEqual({ clipId: "intro:a", status: "blocked" });
    const q = audio.play("intro:a", "/intro.ogg");
    el.pending[1]!.reject(domError("NotSupportedError"));
    await q;
    expect(audio.getState().status).toBe("error");
    const r = audio.play("help:a", "/help.ogg");
    el.pending[2]!.resolve();
    await r;
    el.emit("error");
    expect(audio.getState()).toEqual({ clipId: "help:a", status: "error" });
  });

  it("toggle pauses, resumes without rewinding, and replays another clip from the start", async () => {
    const { el, audio } = setup();
    const p = audio.toggle("prompt:a", "/prompt.ogg");
    el.pending[0]!.resolve();
    await p;
    el.currentTime = 1.5;
    await audio.toggle("prompt:a", "/prompt.ogg");
    expect(audio.getState()).toEqual({ clipId: "prompt:a", status: "paused" });
    expect(el.paused).toBe(true);
    const resume = audio.toggle("prompt:a", "/prompt.ogg");
    expect(el.currentTime).toBe(1.5);
    el.pending[1]!.resolve();
    await resume;
    expect(audio.getState().status).toBe("playing");
    const replay = audio.play("prompt:a", "/prompt.ogg");
    expect(el.currentTime).toBe(0);
    el.pending[2]!.resolve();
    await replay;
  });

  it("stop silences and forgets; a late play() resolution after stop does not resurrect the clip", async () => {
    const { el, audio } = setup();
    const p = audio.play("intro:a", "/intro.ogg");
    audio.stop();
    expect(el.src).toBe("");
    el.pending[0]!.resolve();
    await p;
    expect(audio.getState()).toEqual({ clipId: null, status: "idle" });
    el.emit("error"); // an element without source: not a clip error
    expect(audio.getState().status).toBe("idle");
  });

  it("notifies subscribers and releases listeners on dispose (and still works afterwards)", async () => {
    const { el, audio } = setup();
    let calls = 0;
    const off = audio.subscribe(() => calls++);
    const p = audio.play("intro:a", "/intro.ogg");
    el.pending[0]!.resolve();
    await p;
    expect(calls).toBeGreaterThanOrEqual(2);
    audio.dispose();
    expect(el.listenerCount()).toBe(0);
    off();
    const again = audio.play("intro:a", "/intro.ogg");
    el.pending[1]!.resolve();
    await again;
    expect(audio.getState().status).toBe("playing");
  });

  it("reports error when no element can be created (server, very old browser)", async () => {
    const audio = createPilotAudioController(() => null);
    await audio.play("intro:a", "/intro.ogg");
    expect(audio.getState()).toEqual({ clipId: "intro:a", status: "error" });
  });
});

/* ------------------------------------------------------------------ sort selection */

describe("sort selection state", () => {
  it("pick, toggle, place, move and return, then a complete answer", () => {
    let s = initialSortState(["pomme", "banane", "carotte"]);
    expect(sortAnswer(s)).toBeNull();
    expect(sortReducer(s, { type: "place", groupKey: "fruits" })).toBe(s); // nothing picked: no-op
    s = sortReducer(s, { type: "pick", itemKey: "pomme" });
    expect(s.selected).toBe("pomme");
    expect(sortReducer(s, { type: "pick", itemKey: "pomme" }).selected).toBeNull(); // second press puts it down
    expect(sortReducer(s, { type: "cancel" }).selected).toBeNull();
    s = sortReducer(s, { type: "place", groupKey: "legumes" });
    expect(s).toEqual({ placements: { pomme: "legumes", banane: null, carotte: null }, selected: null });
    s = sortReducer(sortReducer(s, { type: "pick", itemKey: "pomme" }), { type: "place", groupKey: "fruits" });
    expect(s.placements.pomme).toBe("fruits");
    s = sortReducer(sortReducer(s, { type: "pick", itemKey: "pomme" }), { type: "unplace" });
    expect(unplacedItems(s)).toEqual(["pomme", "banane", "carotte"]);
    for (const [item, group] of [["pomme", "fruits"], ["banane", "fruits"], ["carotte", "legumes"]] as const) {
      s = sortReducer(sortReducer(s, { type: "pick", itemKey: item }), { type: "place", groupKey: group });
    }
    expect(sortAnswer(s)).toEqual({
      kind: "sort_by_group",
      assignments: [
        { itemKey: "pomme", groupKey: "fruits" },
        { itemKey: "banane", groupKey: "fruits" },
        { itemKey: "carotte", groupKey: "legumes" },
      ],
    });
    expect(sortReducer(s, { type: "pick", itemKey: "inconnu" })).toBe(s);
  });
});

/* ------------------------------------------------------------------ server-rendered markup */

const never = () => new Promise<never>(() => {});
const render = (snapshot: PilotRunSnapshot, media: PilotMediaAssets = MEDIA, lesson: PilotPlayerLesson = LESSON) =>
  renderToStaticMarkup(createElement(PilotPlayer, { lesson, snapshot, media, onTransition: never }));

/** The snapshot at the start of the compare activity (the first two solved). */
function atCompare(): PilotRunSnapshot {
  let s = fresh();
  for (const key of ["ecoute-chat", "range-fruits-legumes"]) {
    s = step(s, { type: "start", activityKey: key });
    const a = CONTENT.activities[s.activityIndex]!;
    const answer =
      a.kind === "listen_and_choose"
        ? { kind: "listen_and_choose" as const, choiceKey: a.params.correctKey }
        : a.kind === "sort_by_group"
          ? { kind: "sort_by_group" as const, assignments: a.params.items.map((i) => ({ itemKey: i.key, groupKey: i.groupKey })) }
          : null;
    s = step(s, { type: "answer", activityKey: key, answer: answer! });
    s = step(s, { type: "advance", activityKey: key });
  }
  return step(s, { type: "start", activityKey: "plus-de-balles" });
}
/** Every drawn item of the markup: [href, x, y] in document order. */
const drawnImages = (html: string) => [...html.matchAll(/<image href="([^"]*)" x="([^"]*)" y="([^"]*)"/g)].map((m) => [m[1]!, Number(m[2]), Number(m[3])] as const);
const count = (html: string, needle: string) => html.split(needle).length - 1;
const decode = (html: string) => html.replace(/&#x27;/g, "'").replace(/&quot;/g, '"').replace(/&amp;/g, "&");

describe("PilotPlayer markup", () => {
  it("intro: brand, title, French controls, illustration alt, live region, and no autoplaying audio", () => {
    const html = decode(render(fresh()));
    expect(html).toContain(COPY.brand);
    expect(html).toContain(`<h1`);
    expect(html).toContain(CONTENT.titleFr);
    expect(html).toContain(COPY.progress(1, 3));
    expect(html).toContain(COPY.introHeading);
    expect(html).toContain(CONTENT.activities[0]!.introFr);
    expect(html).toContain(`alt="Dessin MED2-A1-DEMO"`);
    expect(html).toContain(`>${COPY.listen}<`);
    expect(html).toContain(`>${COPY.start}<`);
    expect(html).toContain(`role="status"`);
    expect(html).not.toMatch(/<audio|autoplay/i);
    expect(html).not.toMatch(/draggable="true"/);
  });

  it("listen_and_choose: one named button per choice with a decorative image", () => {
    const s = step(fresh(), { type: "start", activityKey: "ecoute-chat" });
    const html = decode(render(s));
    expect(html).toContain(CONTENT.activities[0]!.promptFr);
    expect(html).toContain(`aria-expanded="false"`); // help, closed
    for (const label of ["le chat", "le chien", "la vache"]) expect(html).toContain(`>${label}<`);
    expect(count(html, `alt=""`)).toBe(3);
  });

  it("retry: the gentle retry message is shown and the activity stays open", () => {
    let s = step(fresh(), { type: "start", activityKey: "ecoute-chat" });
    s = step(s, { type: "answer", activityKey: "ecoute-chat", answer: { kind: "listen_and_choose", choiceKey: "vache" } });
    const html = decode(render(s));
    expect(html).toContain(COPY.feedbackRetryHeading);
    expect(html).toContain(CONTENT.activities[0]!.retryFr);
    expect(html).toContain(`>${COPY.tryAgain}<`);
    expect(html).not.toContain(COPY.feedbackPositiveHeading);
  });

  it("sort_by_group: ordinary buttons with aria-pressed, labelled targets, Vérifier disabled until all placed", () => {
    let s = step(fresh(), { type: "start", activityKey: "ecoute-chat" });
    s = step(s, { type: "answer", activityKey: "ecoute-chat", answer: { kind: "listen_and_choose", choiceKey: "chat" } });
    s = step(s, { type: "advance", activityKey: "ecoute-chat" });
    s = step(s, { type: "start", activityKey: "range-fruits-legumes" });
    const html = decode(render(s));
    // Scoped to the item selection buttons: the game bar's « Son » toggle also carries aria-pressed.
    const itemButtons = html.match(/<button\b[^>]*class="discover-card [^"]*"[^>]*>/g) ?? [];
    expect(itemButtons).toHaveLength(3);
    for (const button of itemButtons) expect(button).toContain(`aria-pressed="false"`);
    const soundToggle = html.match(/<button\b[^>]*class="ctl ctl--mute"[^>]*>/)?.[0];
    expect(soundToggle).toContain(`aria-pressed="false"`);
    expect(html).toContain(`aria-label="${COPY.sortPlaceIn("les fruits")}"`);
    expect(html).toContain(`aria-label="${COPY.sortPlaceIn("les légumes")}"`);
    expect(html).toContain(COPY.sortTray);
    expect(html).toMatch(new RegExp(`aria-disabled="true"[^>]*>(?:(?!</button>).)*${COPY.check}`));
    expect(html).not.toMatch(/draggable="true"|ondrag/i);
  });

  it("compare_quantities: same canvas for every group, exactly `quantity` copies of the item, count in the description", () => {
    const html = decode(render(atCompare()));
    expect(count(html, `viewBox="0 0 ${QUANTITY_CANVAS} ${QUANTITY_CANVAS}"`)).toBe(2);
    expect(count(html, `<image`)).toBe(2 + 5);
    expect(count(html, `width="${QUANTITY_ITEM_SIZE}"`)).toBe(7);
    expect(html).toContain(COPY.quantityDescription(2, "Dessin MED2-BALLES-2"));
    expect(html).toContain(COPY.quantityDescription(5, "Dessin MED2-BALLES-5"));
  });

  it("compare_quantities: draws each group at the fixed anchors of its configured distribution, never a hash", () => {
    const drawn = drawnImages(render(atCompare()));
    const want = [...distributionLayout("spread", 2), ...distributionLayout("compact", 5)];
    expect(drawn.map(([, x, y]) => ({ x, y }))).toEqual(want);
    expect(want).not.toEqual([...quantityLayout("plus-de-balles:panier-a", 2), ...quantityLayout("plus-de-balles:panier-b", 5)]);
    // Each copy of a group is its own illustration.
    expect(new Set(drawn.slice(0, 2).map(([href]) => href)).size).toBe(1);
    expect(new Set(drawn.slice(2).map(([href]) => href)).size).toBe(1);
  });

  it("compare_quantities: aliased group refs draw byte-identical shells, and nothing depends on the target", () => {
    const compare = CONTENT.activities[2]!;
    if (compare.kind !== "compare_quantities") throw new Error("fixture");
    // Group ids are aliases of one sprite: the manifest resolves them to the same digest, hence the same src and alt.
    const shell = { src: "/media/v2/illustrations/shell.webp", altFr: "Un coquillage.", widthPx: 512, heightPx: 512 };
    const aliased: PilotMediaAssets = {
      audio: MEDIA.audio,
      illustrations: { ...MEDIA.illustrations, ...Object.fromEntries(compare.params.groups.map((g) => [mediaRefKey(g.illustration), shell])) },
    };
    const most = render(atCompare(), aliased);
    const drawn = drawnImages(most);
    expect(drawn).toHaveLength(7);
    expect(new Set(drawn.map(([href]) => href))).toEqual(new Set([shell.src]));
    expect(count(most, `width="${QUANTITY_ITEM_SIZE}" height="${QUANTITY_ITEM_SIZE}"`)).toBe(7); // one scale for every group
    const text = decode(most);
    expect(text).toContain(COPY.quantityDescription(2, shell.altFr));
    expect(text).toContain(COPY.quantityDescription(5, shell.altFr));
    // Same descriptor with the opposite target: byte-identical markup (no target colour, scale or position).
    const fewest: PilotPlayerLesson = {
      ...LESSON,
      content: { ...CONTENT, activities: CONTENT.activities.map((a) => (a.kind === "compare_quantities" ? { ...a, params: { ...a.params, target: "fewest" as const } } : a)) },
    };
    expect(render(atCompare(), aliased, fewest)).toBe(most);
  });

  it("missing media: text fallbacks and a clear audio message, never a broken image", () => {
    const html = decode(render(fresh(), { illustrations: {}, audio: {} }));
    expect(html).not.toContain("<img");
    expect(html).toContain(COPY.audioMissing);
  });

  it("instruction sound unavailable (TEKA-V2-P07D): answers inert, the adult's written instruction, « Passer sans évaluer »", () => {
    const practice = step(fresh(), { type: "start", activityKey: "ecoute-chat" });
    const prompt = mediaRefKey(CONTENT.activities[0]!.promptAudio);
    const noPrompt: PilotMediaAssets = { illustrations: MEDIA.illustrations, audio: Object.fromEntries(Object.entries(MEDIA.audio).filter(([k]) => k !== prompt)) };
    const html = decode(render(practice, noPrompt));
    expect(html).toContain(`data-audio-unavailable="true"`);
    expect(html).toContain(`data-answers-locked="true"`);
    expect(html).toContain(COPY.adultHeading);
    expect(html).toMatch(new RegExp(`<blockquote[^>]*><p>${CONTENT.activities[0]!.promptFr}</p></blockquote>`));
    expect(html).toContain(COPY.notAssessedNote);
    expect(html).toContain(`>${COPY.skipNotAssessed}<`);
    expect(html).toContain(COPY.audioMissing);
    expect(html).not.toContain(`>${COPY.retrySound}<`); // nothing to retry: the clip is not resolved
    // Every choice is inert: nothing can be sent, so nothing can be judged.
    const choices = html.match(/<button\b[^>]*class="option[^"]*"[^>]*>/g) ?? [];
    expect(choices).toHaveLength(3);
    for (const c of choices) expect(c).toContain(`aria-disabled="true"`);
    // With the sound resolved: no lock, no adult panel.
    const normal = decode(render(practice));
    expect(normal).not.toContain("data-audio-unavailable");
    expect(normal).not.toContain(COPY.adultHeading);
    expect(normal).not.toContain(COPY.skipNotAssessed);
  });

  it("completion: friendly for the child, factual for the parent, no mastery or score claim", () => {
    const s: PilotRunSnapshot = { ...fresh(), stage: "complete", activityIndex: 3, revision: 12, sequence: 11, transition: "advance" };
    const html = decode(render(s));
    expect(html).toContain(COPY.completeHeading);
    expect(html).toContain(CONTENT.parentSummaryFr);
    for (const a of CONTENT.activities) expect(html).toContain(a.promptFr);
    expect(html).not.toMatch(/maîtris|acquis|score|points|%|\d+\s*\/\s*\d+/i);
    expect(html).not.toContain(COPY.progress(3, 3));
  });

  it("refuses to play a run pinned to another lesson version or an incoherent run", () => {
    expect(decode(render({ ...fresh(), lessonVersion: 2 }))).toContain(COPY.mismatch);
    expect(decode(render({ ...fresh(), stage: "solved" }))).toContain(COPY.incoherent);
  });
});

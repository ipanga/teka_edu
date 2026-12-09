/**
 * TEKA-V2-P07D.1 (owner order 07-D.1 §3, §2): audio-dependent assessment policy (classification, answer gate, the audio
 * controller's "heard to the end" marker, player markup) and the TD-32 rollback preflight decision and pins.
 * Fictional fixtures plus a read-only scan of the repository's lesson content; no database, network or browser.
 */
import { createHash } from "node:crypto";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { decide, type CompatCounts } from "../../scripts/v2/rollback-preflight-lib";
import { V2_NOT_ASSESSED_MIGRATION } from "../../scripts/db/production/production-db";
import { objectiveFamily, PILOT_ASSESSMENT_OVERRIDES, pilotAnswerGate, pilotAssessmentClass, type PilotSoundFacts } from "@/components/v2/pilot/assessment";
import { createPilotAudioController, type PilotAudioElement } from "@/components/v2/pilot/audio";
import { COPY } from "@/components/v2/pilot/copy";
import { PilotCompletion } from "@/components/v2/pilot/PilotCompletion";

const ROOT = new URL("../../", import.meta.url).pathname;

describe("assessment class (deterministic rule)", () => {
  it("guided practice is adult-guided whatever its objective", () => {
    expect(pilotAssessmentClass({ kind: "guided_practice", objectiveId: "LAN.VOC.PS.01" })).toBe("adult_guided");
    expect(pilotAssessmentClass({ kind: "guided_practice", objectiveId: "MAT.CARD.PS.01" })).toBe("adult_guided");
  });
  it("every LAN.* family and ART.SND are audio-dependent; other families are visual", () => {
    for (const id of ["LAN.VOC.PS.01", "LAN.SYN.MS.02", "LAN.PHON.GS.03", "LAN.LET.GS.01", "LAN.STORY.MS.01", "LAN.DISC.PS.01", "ART.SND.MS.04"]) {
      expect(pilotAssessmentClass({ kind: "listen_and_choose", objectiveId: id })).toBe("audio_dependent");
    }
    for (const id of ["MAT.CARD.PS.01", "MAT.PAT.MS.01", "MAT.SHAPE.GS.02", "TEM.TIME.MS.01", "TEM.SPACE.PS.01", "VIV.BODY.PS.01", "ART.VIS.MS.01"]) {
      expect(pilotAssessmentClass({ kind: "listen_and_choose", objectiveId: id })).toBe("visual");
    }
    // The kind does not decide: a sort on letters is audio-dependent, a listen-and-choose on shapes is visual.
    expect(pilotAssessmentClass({ kind: "sort_by_group", objectiveId: "LAN.LET.GS.01" })).toBe("audio_dependent");
  });
  it("an objective id that does not parse is audio-dependent (fail-safe); no curated override today", () => {
    expect(objectiveFamily("nonsense")).toBeNull();
    expect(pilotAssessmentClass({ kind: "listen_and_choose", objectiveId: "nonsense" })).toBe("audio_dependent");
    expect(Object.keys(PILOT_ASSESSMENT_OVERRIDES)).toEqual([]);
  });

  it("classifies every activity of the repository's lesson content (per-kind table)", () => {
    const files: string[] = [];
    const walk = (d: string) => {
      for (const n of readdirSync(d)) {
        const p = join(d, n);
        if (statSync(p).isDirectory()) walk(p);
        else if (n.endsWith(".json")) files.push(p);
      }
    };
    walk(join(ROOT, "content/v2"));
    const seen = new Map<string, { kind: string; objectiveId: string }>();
    const visit = (v: unknown) => {
      if (Array.isArray(v)) return v.forEach(visit);
      if (typeof v !== "object" || v === null) return;
      const o = v as Record<string, unknown>;
      if (o.schema === "teka-v2-pilot/1" && Array.isArray(o.activities)) {
        for (const a of o.activities as { key: string; kind: string; objectiveId: string }[]) seen.set(`${String(o.titleFr)}|${a.key}`, a);
        return;
      }
      Object.values(o).forEach(visit);
    };
    for (const f of files) visit(JSON.parse(readFileSync(f, "utf8")));
    const table = new Map<string, Record<string, number>>();
    for (const a of seen.values()) {
      const row = table.get(a.kind) ?? {};
      const c = pilotAssessmentClass(a);
      row[c] = (row[c] ?? 0) + 1;
      table.set(a.kind, row);
    }
    expect(seen.size).toBeGreaterThan(500);
    // Invariants of the rule over real content: guided practice only adult-guided, nothing else adult-guided, and the
    // count-only kinds (MAT.CARD) never audio-dependent.
    for (const [kind, row] of table) {
      if (kind === "guided_practice") expect(Object.keys(row)).toEqual(["adult_guided"]);
      else expect(row.adult_guided).toBeUndefined();
    }
    for (const k of ["build_collection", "compare_quantities", "match_equal_sets"]) expect(Object.keys(table.get(k) ?? { visual: 1 })).toEqual(["visual"]);
    console.info(`[p07d1] assessment classes by kind over ${seen.size} unique activities: ${JSON.stringify(Object.fromEntries([...table].sort()))}`);
  });
});

describe("answer gate", () => {
  const base: PilotSoundFacts = { assessment: "audio_dependent", heard: false, promptMissing: false, promptFailed: false, muted: false, promptBusy: false };
  it("audio-dependent: closed until heard; loading/playing waits, otherwise « Écouter la consigne »", () => {
    expect(pilotAnswerGate({ ...base, promptBusy: true })).toEqual({ answersLocked: true, soundUnavailable: false, listenFirst: false, visualNoSound: false });
    expect(pilotAnswerGate(base)).toEqual({ answersLocked: true, soundUnavailable: false, listenFirst: true, visualNoSound: false });
    expect(pilotAnswerGate({ ...base, heard: true })).toEqual({ answersLocked: false, soundUnavailable: false, listenFirst: false, visualNoSound: false });
  });
  it("audio-dependent: VOLUNTARY MUTE, playback failure and a missing clip give the same fallback (closed, skip offered)", () => {
    for (const f of [{ muted: true }, { promptFailed: true }, { promptMissing: true }, { muted: true, promptBusy: true }]) {
      expect(pilotAnswerGate({ ...base, ...f })).toEqual({ answersLocked: true, soundUnavailable: true, listenFirst: false, visualNoSound: false });
    }
    // Heard once in this session: a later mute or failure no longer closes it (the instruction is known).
    expect(pilotAnswerGate({ ...base, heard: true, muted: true }).answersLocked).toBe(false);
  });
  it("visual: never closed by sound; written instruction when the clip is missing or failed, not for a chosen mute", () => {
    const v = { ...base, assessment: "visual" as const };
    expect(pilotAnswerGate(v)).toEqual({ answersLocked: false, soundUnavailable: false, listenFirst: false, visualNoSound: false });
    expect(pilotAnswerGate({ ...v, muted: true }).answersLocked).toBe(false);
    expect(pilotAnswerGate({ ...v, promptFailed: true })).toEqual({ answersLocked: false, soundUnavailable: false, listenFirst: false, visualNoSound: true });
    expect(pilotAnswerGate({ ...v, promptMissing: true }).visualNoSound).toBe(true);
  });
  it("adult-guided and no activity: never closed", () => {
    expect(pilotAnswerGate({ ...base, assessment: "adult_guided", muted: true }).answersLocked).toBe(false);
    expect(pilotAnswerGate({ ...base, assessment: null, muted: true }).answersLocked).toBe(false);
  });
});

describe("audio controller: heard to the end", () => {
  class El implements PilotAudioElement {
    src = "";
    currentTime = 0;
    preload = "";
    paused = true;
    error = null;
    pending: { resolve: () => void }[] = [];
    private l = new Map<string, Set<() => void>>();
    play() {
      this.paused = false;
      return new Promise<void>((resolve) => this.pending.push({ resolve }));
    }
    pause() {
      this.paused = true;
    }
    load() {}
    removeAttribute() {}
    addEventListener(t: string, fn: () => void) {
      if (!this.l.has(t)) this.l.set(t, new Set());
      this.l.get(t)!.add(fn);
    }
    removeEventListener(t: string, fn: () => void) {
      this.l.get(t)?.delete(fn);
    }
    emit(t: string) {
      for (const fn of this.l.get(t) ?? []) fn();
    }
  }
  const setup = () => {
    const el = new El();
    return { el, audio: createPilotAudioController(() => el) };
  };
  it("only a clip played to its end is marked; stop and replay clear the mark", async () => {
    const { el, audio } = setup();
    const p = audio.play("prompt:a", "/a.ogg");
    el.pending[0]!.resolve();
    await p;
    el.emit("ended");
    expect(audio.getState()).toEqual({ clipId: null, status: "idle", ended: "prompt:a" });
    void audio.play("prompt:a", "/a.ogg"); // replay: loading, no mark
    expect(audio.getState().ended).toBeUndefined();
    audio.stop();
    expect(audio.getState()).toEqual({ clipId: null, status: "idle" });
  });
  it("an `ended` while still loading (never played) is not « heard »", () => {
    const { el, audio } = setup();
    void audio.play("prompt:a", "/a.ogg");
    el.emit("ended");
    expect(audio.getState().ended).toBeUndefined();
  });
});

describe("muted adult note", () => {
  it("names the action the adult can take (restore, not retry)", () => {
    expect(COPY.notAssessedNoteMuted).toContain("Remettez le son");
    expect(COPY.notAssessedNoteMuted).not.toContain("Réessayez");
  });
});

describe("end screen counts", () => {
  const lesson = { titleFr: "Une leçon", parentSummaryFr: "Résumé.", activities: [] } as unknown as Parameters<typeof PilotCompletion>[0]["lesson"];
  const html = (props: Partial<Parameters<typeof PilotCompletion>[0]>) =>
    renderToStaticMarkup(createElement(PilotCompletion, { lesson, actions: null, ...props } as Parameters<typeof PilotCompletion>[0]));
  it("reports assessed and not assessed separately; nothing assessed = to redo; nothing shown without a skip", () => {
    expect(html({ notAssessed: ["a"], assessedCount: 2 })).toContain(COPY.completeAssessed(2, 1));
    expect(html({ notAssessed: ["a"], assessedCount: 2 })).not.toContain(COPY.completeNothingAssessed);
    expect(html({ notAssessed: ["a", "b"], assessedCount: 0 })).toContain(COPY.completeNothingAssessed);
    expect(html({})).not.toContain("data-assessment-counts");
  });
});

describe("TD-32 rollback preflight", () => {
  const counts = (o: Partial<CompatCounts> = {}): CompatCounts => ({
    schema: "teka-v2-rollback-compat/1",
    runs: 10,
    unreadableBy07c: { in_progress: 0, completed: 0, ended: 0 },
    runsWithNotAssessedRecords: 0,
    notAssessedRecords: 0,
    completedNothingAssessed: 0,
    ...o,
  });
  it("safe only without 07-D-shaped runs and without hidden not-assessed facts", () => {
    expect(decide("07c", counts(), false)).toMatchObject({ exit: 0, verdict: "safe" });
  });
  it("refuses any run 07-C cannot read, even acknowledged", () => {
    expect(decide("07c", counts({ unreadableBy07c: { in_progress: 1, completed: 0, ended: 0 } }), true)).toMatchObject({ exit: 2, verdict: "refused_unreadable" });
    expect(decide("07c", counts({ unreadableBy07c: { in_progress: 0, completed: 0, ended: 3 } }), true).exit).toBe(2);
  });
  it("refuses hidden not-assessed facts until acknowledged", () => {
    const c = counts({ runsWithNotAssessedRecords: 2, notAssessedRecords: 3, completedNothingAssessed: 1 });
    expect(decide("07c", c, false)).toMatchObject({ exit: 4, verdict: "refused_needs_acknowledgement" });
    expect(decide("07c", c, true)).toMatchObject({ exit: 0, verdict: "safe" });
  });
  it("cannot verify (fail-closed) without the 0031 counts or with an unknown shape", () => {
    expect(decide("07c", null, true)).toMatchObject({ exit: 3, verdict: "cannot_verify" });
    expect(decide("07c", { ...counts(), schema: "other" }, true).exit).toBe(3);
    expect(decide("07c", { ...counts(), runs: -1 }, true).exit).toBe(3);
  });
  it("the 0031 down script pins the reviewed 0031 hash and journal row", () => {
    const down = readFileSync(join(ROOT, "docs/v2-phase07d1/player/rollback-0031.sql"), "utf8");
    const sha = createHash("sha256").update(readFileSync(join(ROOT, "src/server/db/migrations/0031_v2_not_assessed.sql"))).digest("hex");
    expect(down).toContain(`'${sha}'`);
    expect(sha).toBe(V2_NOT_ASSESSED_MIGRATION.hash);
    expect(down.match(/1797500000000/g)?.length).toBeGreaterThanOrEqual(3);
    expect(String(V2_NOT_ASSESSED_MIGRATION.createdAt)).toBe("1797500000000");
  });
});

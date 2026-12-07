/**
 * Correction mode of docs/v2-december/tools/publish-december.mjs (review 06-C N-1, N-2, N-3): the decision logic in
 * scripts/v2/publish-correction.ts against an IN-MEMORY editorial API that follows the server's rules (versions
 * newest first, nextVersionNo = max + 1, create compare-and-set on expectedVersionNo, publication compare-and-set on
 * expectedVisibleEditionId, resumePolicy exactly when superseding). The real route is covered by
 * tests/integration/v2-publish-correction.test.ts. Phase F2 (verification 06-C): resume decided with the server's
 * pilotMediaIssues (V-1), foreign defect slots refused (V-2), the guards that survived mutation tested (V-3), every
 * draft checked before the first publication (V-6).
 */
import { createHash, randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { monthCandidate } from "../../scripts/v2/month";
import {
  CorrectionRefusal,
  o3Conflicts,
  parseResumeRequest,
  pinnedRefs,
  planCorrect,
  publishCorrect,
  resumeMediaIssues,
  type Call,
  type CorrectionRow,
  type Defaults,
  type EditionSummary,
  type EditionView,
  type Lookup,
  type ServedIndexes,
  type ResumeRequest,
} from "../../scripts/v2/publish-correction";
import { canonicalJson, pinPilotLesson, type UnpinnedPilotLesson } from "@/server/v2/pilot/authoring";
import type { PilotMediaIndex } from "@/server/v2/pilot/media";
import { pilotLesson, type PilotLesson } from "@/shared/contracts/v2/pilot";

const ROOT = path.resolve(import.meta.dirname, "../..");
const sha = (s: string) => createHash("sha256").update(s).digest("hex");
const CAL = { profileId: "drc-preschool-2026-2027", versionNo: 1 };
const DEFAULTS: Defaults = { calendar: CAL, sourceReleaseId: null };
const CLOSED: ResumeRequest = { policy: "closed", defects: null };

type Entry = { mediaId: string; version: number; kind: "audio" | "illustration"; sha256: string; transcriptFr?: string };
/** A real November lesson, pinned to fictional digests (bytes = "<id>@<v>"), and its manifest entries. */
function lessonOf(file: string): { lesson: PilotLesson; pins: Record<string, string>; media: Entry[] } {
  const c = monthCandidate.parse(JSON.parse(readFileSync(path.join(ROOT, "content/v2/november", file), "utf8")));
  const pins: Record<string, string> = {};
  const media: Entry[] = [];
  for (const r of c.media.requests) {
    const s = sha(`${r.mediaId}@${r.version}`);
    pins[`${r.mediaId}@${r.version}`] = s;
    media.push({ mediaId: r.mediaId, version: r.version, kind: r.kind, sha256: s, ...(r.kind === "audio" ? { transcriptFr: r.transcriptFr } : {}) });
  }
  return { lesson: pilotLesson.parse(pinPilotLesson(c.fixture.lesson as UnpinnedPilotLesson, pins)), pins, media };
}
const BASE = lessonOf("2026-11-13/GS.json");
const OTHER = lessonOf("2026-11-06/MS.json");
const retitled = (l: PilotLesson, t: string): PilotLesson => pilotLesson.parse({ ...l, titleFr: t });
/** One served manifest holding these entries (pilotMediaIssues reads byRef only; the root symbol is not needed). */
const manifestOf = (...sets: Entry[][]): PilotMediaIndex => {
  const byRef = new Map<string, Entry>();
  const bySha = new Map<string, Entry>();
  for (const e of sets.flat()) {
    byRef.set(`${e.mediaId}@${e.version}`, e);
    if (!bySha.has(e.sha256)) bySha.set(e.sha256, e);
  }
  return { byRef, bySha } as unknown as PilotMediaIndex;
};
const indexOf = (...sets: Entry[][]): ServedIndexes => [manifestOf(...sets)];

type Ed = {
  id: string;
  lessonKey: string;
  versionNo: number;
  gradeCode: string;
  assignmentDate: string;
  slot: number;
  contentOrigin: string;
  calendar: { profileId: string; versionNo: number };
  status: "draft" | "published" | "superseded" | "withdrawn";
  content: PilotLesson;
  contentSha256: string;
};
type Event = { editionId: string; kind: string; resumePolicy: string | null };

/** The in-memory editorial API. `writes` counts every successful POST /editions and /publication. */
class FakeApi {
  editions: Ed[] = [];
  pointer = new Map<string, string>();
  events: Event[] = [];
  writes = 0;
  extraVisible: EditionSummary[] = [];
  /** Test hooks: alter what the server answers (mutation-killing tests, V-3). */
  viewHook: ((v: EditionView) => EditionView) | null = null;
  validateHook: ((v: { ok: boolean; nextVersionNo: number; issues: unknown[] }) => unknown) | null = null;
  route = (e: { gradeCode: string; assignmentDate: string; slot: number }) => `${e.gradeCode}|${e.assignmentDate}|${e.slot}`;
  seed(over: Partial<Ed> & { lessonKey: string; gradeCode: string; assignmentDate: string; content: PilotLesson; versionNo: number }, visible: boolean): Ed {
    const e: Ed = { id: randomUUID(), slot: 1, contentOrigin: "fictional_fixture", calendar: CAL, status: visible ? "published" : "draft", contentSha256: sha(canonicalJson(over.content)), ...over };
    this.editions.push(e);
    if (visible) this.pointer.set(this.route(e), e.id);
    return e;
  }
  next(key: string): number {
    return Math.max(0, ...this.editions.filter((e) => e.lessonKey === key).map((e) => e.versionNo)) + 1;
  }
  view(id: string): EditionView {
    const e = this.editions.find((x) => x.id === id)!;
    const versions = this.editions.filter((x) => x.lessonKey === e.lessonKey).sort((a, b) => b.versionNo - a.versionNo);
    const vis = this.pointer.get(this.route(e)) ?? null;
    return {
      edition: { ...e, baseLessonVersionId: null, sourceReleaseId: null, visible: vis === id },
      content: structuredClone(e.content),
      versions: versions.map((v) => ({ id: v.id })),
      nextVersionNo: this.next(e.lessonKey),
      routeVisibleEditionId: vis,
      check: { ok: true, issues: [] },
    };
  }
  summary(e: Ed): EditionSummary {
    return { id: e.id, lessonKey: e.lessonKey, gradeCode: e.gradeCode, assignmentDate: e.assignmentDate, visible: this.pointer.get(this.route(e)) === e.id };
  }
  lookup: Lookup = {
    onDay: (g, d) => Promise.resolve([...this.editions.filter((e) => e.gradeCode === g && e.assignmentDate === d).map((e) => this.summary(e)), ...this.extraVisible.filter((e) => e.gradeCode === g && e.assignmentDate === d)]),
    keyed: (k) => Promise.resolve([...this.editions.filter((e) => e.lessonKey === k).map((e) => this.summary(e)), ...this.extraVisible.filter((e) => e.lessonKey === k)]),
  };
  call: Call = (method, route, expected, body) => {
    const res = (status: number, data: unknown) => {
      if (status !== expected) throw new Error(`http:${method}:${route}:${status}`);
      return Promise.resolve(data);
    };
    const b = body as Record<string, unknown>;
    if (method === "GET") {
      const m = /^\/editions\/([0-9a-f-]{36})$/.exec(route);
      if (!m || !this.editions.some((e) => e.id === m[1])) return res(404, {});
      const v = this.view(m[1]!);
      return res(200, this.viewHook ? this.viewHook(v) : v);
    }
    if (route === "/validate") {
      const next = this.next(b.lessonKey as string);
      const ok = b.expectedVersionNo === next;
      const v = { ok, nextVersionNo: next, issues: ok ? [] : [{ field: "expectedVersionNo", code: `expected_version:${next}` }] };
      return res(200, this.validateHook ? this.validateHook(v) : v);
    }
    if (route === "/editions") {
      if (b.expectedVersionNo !== this.next(b.lessonKey as string)) return res(409, {});
      const e = this.seed({ lessonKey: b.lessonKey as string, gradeCode: b.gradeCode as string, assignmentDate: b.assignmentDate as string, content: pilotLesson.parse(b.content), versionNo: b.expectedVersionNo }, false);
      this.writes++;
      return res(201, { editionId: e.id, contentSha256: e.contentSha256, versionNo: e.versionNo });
    }
    const p = /^\/editions\/([0-9a-f-]{36})\/publication$/.exec(route);
    if (p) {
      const e = this.editions.find((x) => x.id === p[1])!;
      const cur = this.pointer.get(this.route(e)) ?? null;
      if (e.status !== "draft" || b.reviewedSha256 !== e.contentSha256 || b.expectedVisibleEditionId !== cur) return res(409, {});
      if ((b.expectedVisibleEditionId === null) !== (b.resumePolicy === null)) return res(422, {});
      expect(b.review).toEqual({ contentReviewed: true, mediaNotHumanApproved: true, notForProduction: true });
      if (cur) {
        this.editions.find((x) => x.id === cur)!.status = "superseded";
        this.events.push({ editionId: cur, kind: "superseded", resumePolicy: b.resumePolicy as string });
      }
      e.status = "published";
      this.pointer.set(this.route(e), e.id);
      this.events.push({ editionId: e.id, kind: "published", resumePolicy: null });
      this.writes++;
      return res(201, {});
    }
    return res(404, {});
  };
}

const KEY = "pilot.november.LSN2-GS-1110";
function row(content: PilotLesson, over: Partial<CorrectionRow> = {}): CorrectionRow {
  return { slot: "2026-11-13/GS", date: "2026-11-13", grade: "GS", lessonKey: KEY, content, contentCanonical: canonicalJson(content), ...over };
}
const defaultsFor = () => Promise.resolve(DEFAULTS);
const words = { ownerWords: () => "Fixture privée et fictive. Contrôles automatiques seulement." };
async function refusal(p: Promise<unknown>): Promise<string> {
  try {
    await p;
  } catch (e) {
    if (e instanceof CorrectionRefusal) return e.message;
    throw e;
  }
  throw new Error("expected a refusal");
}

/** v1 published on the 11-13 GS route; returns the api and v1. */
function published(): { api: FakeApi; v1: Ed } {
  const api = new FakeApi();
  const v1 = api.seed({ lessonKey: KEY, gradeCode: "GS", assignmentDate: "2026-11-13", content: BASE.lesson, versionNo: 1 }, true);
  return { api, v1 };
}

describe("publish --correct: correction path", () => {
  it("publish v1, correct to v2: v1 superseded with resume closed (default), v2 visible; a rerun is a no-op", async () => {
    const { api, v1 } = published();
    const v2content = retitled(BASE.lesson, "Des verbes précis (corrigé)");
    const rows = [row(v2content)];
    await planCorrect(api.call, rows, api.lookup, defaultsFor, CLOSED, indexOf(BASE.media));
    expect(api.writes).toBe(0);
    expect(rows[0]).toMatchObject({ status: "to_correct", expectedVersionNo: 2, supersedes: v1.id, previousVersionNo: 1, resumePolicy: "closed" });
    await publishCorrect(api.call, rows, words);
    expect(rows[0]).toMatchObject({ status: "corrected", versionNo: 2 });
    expect(api.view(v1.id).edition.status).toBe("superseded");
    expect(api.view(rows[0]!.id!).routeVisibleEditionId).toBe(rows[0]!.id);
    expect(api.events.filter((e) => e.kind === "superseded")).toEqual([{ editionId: v1.id, kind: "superseded", resumePolicy: "closed" }]);
    // Rerun (or a verify after the correction): nothing to do, nothing written.
    const writes = api.writes;
    const again = [row(v2content)];
    await planCorrect(api.call, again, api.lookup, defaultsFor, CLOSED, indexOf(BASE.media));
    expect(again[0]).toMatchObject({ status: "already_current", versionNo: 2, resumePolicy: null });
    await publishCorrect(api.call, again, words);
    expect(api.writes).toBe(writes);
    expect(api.editions).toHaveLength(2);
  });

  it("a lost draft response: the identical newest draft is reused (draft_exists), not recreated", async () => {
    const { api, v1 } = published();
    const v2content = retitled(BASE.lesson, "Corrigé");
    api.seed({ lessonKey: KEY, gradeCode: "GS", assignmentDate: "2026-11-13", content: v2content, versionNo: 2 }, false);
    const rows = [row(v2content)];
    await planCorrect(api.call, rows, api.lookup, defaultsFor, CLOSED, indexOf(BASE.media));
    expect(rows[0]!.status).toBe("draft_exists");
    await publishCorrect(api.call, rows, words);
    expect(api.editions).toHaveLength(2);
    expect(api.view(v1.id).edition.status).toBe("superseded");
  });

  it("refuses a newer draft with other content", async () => {
    const { api } = published();
    api.seed({ lessonKey: KEY, gradeCode: "GS", assignmentDate: "2026-11-13", content: retitled(BASE.lesson, "Autre brouillon"), versionNo: 2 }, false);
    expect(await refusal(planCorrect(api.call, [row(retitled(BASE.lesson, "Corrigé"))], api.lookup, defaultsFor, CLOSED, indexOf(BASE.media)))).toBe("2026-11-13/GS:correct:newer_version_differs");
  });

  it("refuses when the route pointer moved between plan and publish", async () => {
    const { api } = published();
    const rows = [row(retitled(BASE.lesson, "Corrigé"))];
    await planCorrect(api.call, rows, api.lookup, defaultsFor, CLOSED, indexOf(BASE.media));
    const intruder = api.seed({ lessonKey: KEY, gradeCode: "GS", assignmentDate: "2026-11-13", content: retitled(BASE.lesson, "Intrus"), versionNo: 2 }, false);
    intruder.status = "published";
    api.pointer.set("GS|2026-11-13|1", intruder.id);
    rows[0]!.expectedVersionNo = 3; // what a create after the intruder would need; the check is on the pointer
    expect(await refusal(publishCorrect(api.call, rows, words))).toBe("2026-11-13/GS:conflict:route_pointer_moved");
  });

  it("refuses a route whose key has editions but none visible (withdrawn), or two visible", async () => {
    const { api, v1 } = published();
    api.pointer.delete("GS|2026-11-13|1");
    v1.status = "withdrawn";
    expect(await refusal(planCorrect(api.call, [row(retitled(BASE.lesson, "x"))], api.lookup, defaultsFor, CLOSED, indexOf(BASE.media)))).toBe("2026-11-13/GS:correct:route_needs_exactly_one_visible_edition");
    const two = published();
    two.api.extraVisible.push({ id: randomUUID(), lessonKey: KEY, gradeCode: "GS", assignmentDate: "2026-11-13", visible: true });
    expect(await refusal(planCorrect(two.api.call, [row(retitled(BASE.lesson, "x"))], two.api.lookup, defaultsFor, CLOSED, indexOf(BASE.media)))).toBe("2026-11-13/GS:correct:route_needs_exactly_one_visible_edition");
  });

  it("refuses another lesson on the route, the key on another date, another origin or another calendar; nothing is written", async () => {
    const a = published();
    a.api.seed({ lessonKey: "pilot.november.other", gradeCode: "GS", assignmentDate: "2026-11-13", content: OTHER.lesson, versionNo: 1, slot: 2 }, true);
    expect(await refusal(planCorrect(a.api.call, [row(retitled(BASE.lesson, "x"))], a.api.lookup, defaultsFor, CLOSED, indexOf(BASE.media)))).toBe("2026-11-13/GS:conflict:another_lesson_on_day_and_grade");
    const b = published();
    expect(await refusal(planCorrect(b.api.call, [row(retitled(BASE.lesson, "x"), { slot: "2026-11-16/GS", date: "2026-11-16" })], b.api.lookup, defaultsFor, CLOSED, indexOf(BASE.media)))).toBe(
      "2026-11-16/GS:conflict:lesson_key_used_elsewhere",
    );
    const c = published();
    c.v1.contentOrigin = "canonical";
    expect(await refusal(planCorrect(c.api.call, [row(retitled(BASE.lesson, "x"))], c.api.lookup, defaultsFor, CLOSED, indexOf(BASE.media)))).toBe("2026-11-13/GS:correct:visible_edition_unexpected");
    const d = published();
    const otherCal = () => Promise.resolve({ calendar: { profileId: CAL.profileId, versionNo: 2 }, sourceReleaseId: null });
    expect(await refusal(planCorrect(d.api.call, [row(retitled(BASE.lesson, "x"))], d.api.lookup, otherCal, CLOSED, indexOf(BASE.media)))).toBe("2026-11-13/GS:correct:visible_edition_unexpected");
    const e = published();
    expect(await refusal(planCorrect(e.api.call, [row(retitled(BASE.lesson, "x"), { grade: "MS", slot: "2026-11-13/MS" })], e.api.lookup, defaultsFor, CLOSED, indexOf(BASE.media)))).toBe(
      "2026-11-13/MS:conflict:lesson_key_used_elsewhere",
    );
    expect([a, b, c, d, e].map((x) => x.api.writes)).toEqual([0, 0, 0, 0, 0]);
  });

  it("a batch may mix a first publication and a correction (N-3)", async () => {
    const { api, v1 } = published();
    const fresh = row(OTHER.lesson, { slot: "2026-11-06/MS", date: "2026-11-06", grade: "MS", lessonKey: "pilot.november.LSN2-MS-1105" });
    const rows = [row(retitled(BASE.lesson, "Corrigé")), fresh];
    await planCorrect(api.call, rows, api.lookup, defaultsFor, CLOSED, indexOf(BASE.media, OTHER.media));
    expect(rows.map((r) => r.status)).toEqual(["to_correct", "to_create"]);
    expect(fresh).toMatchObject({ expectedVersionNo: 1, supersedes: null, resumePolicy: null });
    await publishCorrect(api.call, rows, words);
    expect(rows.map((r) => r.status)).toEqual(["corrected", "published"]);
    expect(api.view(fresh.id!).routeVisibleEditionId).toBe(fresh.id);
    expect(api.view(v1.id).edition.status).toBe("superseded");
    expect(api.events.filter((e) => e.kind === "superseded")).toHaveLength(1);
  });
});

describe("publish --correct: resume policy and rule O-3", () => {
  const changed = () => retitled(BASE.lesson, "Corrigé");

  it("resume_allowed needs an explicit defect declaration, and refuses a declared defect", async () => {
    const { api } = published();
    const undeclared: ResumeRequest = { policy: "resume_allowed", defects: null };
    expect(await refusal(planCorrect(api.call, [row(changed())], api.lookup, defaultsFor, undeclared, indexOf(BASE.media)))).toBe("2026-11-13/GS:resume_refused:declare_known_defects_of_the_superseded_editions");
    const flagged: ResumeRequest = { policy: "resume_allowed", defects: new Set(["2026-11-13/GS"]) };
    expect(await refusal(planCorrect(api.call, [row(changed())], api.lookup, defaultsFor, flagged, indexOf(BASE.media)))).toBe("2026-11-13/GS:resume_refused:content_defect_flagged");
    expect(api.writes).toBe(0);
  });

  it("V-1: resume_allowed follows the server's rule: refused when an old mediaId@version is gone even if its bytes survive under @2", async () => {
    const ok: ResumeRequest = { policy: "resume_allowed", defects: new Set() };
    const { api } = published();
    // The phase F situation: same bytes, bumped to @2; the old @1 entry is not in the served manifest.
    const bumped = BASE.media.map((e) => (e.mediaId === "MED2-NOV-V-GS-1113-2-INTRO" ? { ...e, version: 2 } : e));
    const served = indexOf(bumped);
    expect(served[0]!.bySha.has(BASE.pins["MED2-NOV-V-GS-1113-2-INTRO@1"]!)).toBe(true);
    expect(await refusal(planCorrect(api.call, [row(changed())], api.lookup, defaultsFor, ok, served))).toBe(
      "2026-11-13/GS:resume_refused:old_edition_not_playable_from_served_manifests:1:missing:gs1113-2:intro_audio:MED2-NOV-V-GS-1113-2-INTRO@1",
    );
    // Rebound bytes and a changed transcript are refused too.
    const rebound = BASE.media.map((e) => (e.mediaId === "MED2-NOV-V-GS-1113-2-INTRO" ? { ...e, sha256: sha("new bytes") } : e));
    expect(await refusal(planCorrect(api.call, [row(changed())], api.lookup, defaultsFor, ok, indexOf(rebound)))).toMatch(/:resume_refused:old_edition_not_playable_from_served_manifests:1:digest_mismatch:gs1113-2:intro_audio:/);
    const retold = BASE.media.map((e) => (e.mediaId === "MED2-NOV-V-GS-1113-2-INTRO" ? { ...e, transcriptFr: "Autre texte." } : e));
    expect(await refusal(planCorrect(api.call, [row(changed())], api.lookup, defaultsFor, ok, indexOf(retold)))).toMatch(/:transcript_mismatch:gs1113-2:intro_audio:/);
    expect(await refusal(planCorrect(api.call, [row(changed())], api.lookup, defaultsFor, ok, []))).toBe("2026-11-13/GS:resume_refused:old_edition_not_playable_from_served_manifests:1:no_served_manifest");
    expect(api.writes).toBe(0);
  });

  it("V-1: with several served manifests (multi-manifest fixture store) one that resolves the whole old edition is enough", async () => {
    const { api } = published();
    const bumped = BASE.media.map((e) => (e.mediaId === "MED2-NOV-V-GS-1113-2-INTRO" ? { ...e, version: 2 } : e));
    const rows = [row(changed())];
    await planCorrect(api.call, rows, api.lookup, defaultsFor, { policy: "resume_allowed", defects: new Set() }, [manifestOf(bumped), manifestOf(BASE.media)]);
    expect(rows[0]!.resumePolicy).toBe("resume_allowed");
    // Split across two manifests is not enough: the server resolves a lesson from ONE manifest.
    const half = Math.floor(BASE.media.length / 2);
    const split = [manifestOf(BASE.media.slice(0, half)), manifestOf(BASE.media.slice(half))];
    expect(await refusal(planCorrect(api.call, [row(changed())], api.lookup, defaultsFor, { policy: "resume_allowed", defects: new Set() }, split))).toMatch(/old_edition_not_playable_from_served_manifests/);
    expect(resumeMediaIssues(BASE.lesson, split).length).toBeGreaterThan(0);
    expect(resumeMediaIssues({ schema: "nope" }, indexOf(BASE.media))).toEqual(["old_content_invalid"]);
  });

  it("V-2: --old-defects naming a slot outside the batch, or a row that is not corrected, is refused", async () => {
    const { api } = published();
    const typo: ResumeRequest = { policy: "resume_allowed", defects: new Set(["2026-11-13/MS"]) };
    expect(await refusal(planCorrect(api.call, [row(changed())], api.lookup, defaultsFor, typo, indexOf(BASE.media)))).toBe("usage:old_defects_slot_not_in_batch:2026-11-13/MS");
    const fresh = row(OTHER.lesson, { slot: "2026-11-06/MS", date: "2026-11-06", grade: "MS", lessonKey: "pilot.november.LSN2-MS-1105" });
    const onCreated: ResumeRequest = { policy: "resume_allowed", defects: new Set(["2026-11-06/MS"]) };
    expect(await refusal(planCorrect(api.call, [row(changed()), fresh], api.lookup, defaultsFor, onCreated, indexOf(BASE.media, OTHER.media)))).toBe(
      "usage:old_defects_slot_not_a_corrected_row:2026-11-06/MS",
    );
    expect(api.writes).toBe(0);
  });

  it("resume_allowed is used when every condition holds, and recorded on the supersession", async () => {
    const { api, v1 } = published();
    const rows = [row(changed())];
    await planCorrect(api.call, rows, api.lookup, defaultsFor, { policy: "resume_allowed", defects: new Set() }, indexOf(BASE.media));
    expect(rows[0]!.resumePolicy).toBe("resume_allowed");
    await publishCorrect(api.call, rows, words);
    expect(api.events.find((e) => e.kind === "superseded")).toEqual({ editionId: v1.id, kind: "superseded", resumePolicy: "resume_allowed" });
  });

  it("rule O-3: a candidate re-binding a mediaId@version of the old edition to new bytes is refused, whatever the policy", async () => {
    const { api } = published();
    const k = "MED2-NOV-V-GS-1113-2-INTRO@1";
    expect(BASE.pins[k]).toBeDefined();
    const repinned = pilotLesson.parse(JSON.parse(JSON.stringify(BASE.lesson).replace(BASE.pins[k]!, sha("other bytes"))));
    expect(o3Conflicts(BASE.lesson, repinned)).toEqual([k]);
    expect(await refusal(planCorrect(api.call, [row(repinned)], api.lookup, defaultsFor, CLOSED, indexOf(BASE.media)))).toBe(`2026-11-13/GS:o3:media_version_rebound:1:${k}`);
  });

  it("pinnedRefs and resumeMediaIssues read every pinned reference", () => {
    const refs = pinnedRefs(BASE.lesson);
    expect(refs.length).toBeGreaterThan(20);
    expect(refs.every((r) => BASE.pins[`${r.mediaId}@${r.version}`] === r.sha256)).toBe(true);
    expect(resumeMediaIssues(BASE.lesson, indexOf(BASE.media))).toEqual([]);
  });

  it("parseResumeRequest: closed by default; resume_allowed only with a well-formed defect declaration", () => {
    expect(parseResumeRequest(undefined, undefined)).toEqual({ policy: "closed", defects: null });
    expect(parseResumeRequest("resume_allowed", undefined)).toEqual({ policy: "resume_allowed", defects: null });
    expect(parseResumeRequest("resume_allowed", "none")).toEqual({ policy: "resume_allowed", defects: new Set() });
    expect(parseResumeRequest("resume_allowed", "2026-11-13/GS,2026-11-26/PS").defects).toEqual(new Set(["2026-11-13/GS", "2026-11-26/PS"]));
    expect(() => parseResumeRequest("open", undefined)).toThrow(CorrectionRefusal);
    expect(() => parseResumeRequest("closed", "none")).toThrow(CorrectionRefusal);
    expect(() => parseResumeRequest("resume_allowed", "13/11/GS")).toThrow(CorrectionRefusal);
  });
});

describe("publish --correct: guards that survived mutation (verification 06-C V-3) and V-6", () => {
  const changed = () => retitled(BASE.lesson, "Corrigé");
  const plan = (api: FakeApi, rows: CorrectionRow[]) => planCorrect(api.call, rows, api.lookup, defaultsFor, CLOSED, indexOf(BASE.media, OTHER.media));

  it("M13: a reused newer draft must be exactly version n+1 of the visible edition", async () => {
    const { api, v1 } = published();
    api.seed({ lessonKey: KEY, gradeCode: "GS", assignmentDate: "2026-11-13", content: changed(), versionNo: 2 }, false);
    api.viewHook = (v) => (v.edition.id === v1.id ? { ...v, nextVersionNo: 4 } : v);
    expect(await refusal(plan(api, [row(changed())]))).toBe("2026-11-13/GS:correct:newer_version_differs");
  });

  it("M14: a reused newer version must still be a draft", async () => {
    const { api } = published();
    const d = api.seed({ lessonKey: KEY, gradeCode: "GS", assignmentDate: "2026-11-13", content: changed(), versionNo: 2 }, false);
    d.status = "withdrawn";
    expect(await refusal(plan(api, [row(changed())]))).toBe("2026-11-13/GS:correct:newer_version_differs");
  });

  it("M15: a failed server validation refuses the row (correction and first publication)", async () => {
    const { api } = published();
    api.validateHook = (v) => ({ ...v, ok: false, issues: [{ field: "content", code: "objective_unknown_for_grade" }] });
    expect(await refusal(plan(api, [row(changed())]))).toBe("2026-11-13/GS:server_validation:content=objective_unknown_for_grade");
    const fresh = row(OTHER.lesson, { slot: "2026-11-06/MS", date: "2026-11-06", grade: "MS", lessonKey: "pilot.november.LSN2-MS-1105" });
    expect(await refusal(plan(api, [fresh]))).toBe("2026-11-06/MS:server_validation:content=objective_unknown_for_grade");
    api.validateHook = (v) => ({ ...v, nextVersionNo: 7 });
    expect(await refusal(plan(api, [row(changed())]))).toBe("2026-11-13/GS:server_validation:");
    expect(api.writes).toBe(0);
  });

  it("M22: a draft whose server checks fail is not published, and (V-6) no other row of the run is published either", async () => {
    const { api, v1 } = published();
    const fresh = row(OTHER.lesson, { slot: "2026-11-06/MS", date: "2026-11-06", grade: "MS", lessonKey: "pilot.november.LSN2-MS-1105" });
    const rows = [fresh, row(changed())];
    await plan(api, rows);
    api.viewHook = (v) => (v.edition.status === "draft" && v.edition.lessonKey === KEY ? { ...v, check: { ok: false, issues: [{ code: "media_missing" }] } } : v);
    expect(await refusal(publishCorrect(api.call, rows, words))).toBe("2026-11-13/GS:draft_checks_fail:media_missing");
    expect(api.events).toEqual([]);
    expect(api.view(v1.id).routeVisibleEditionId).toBe(v1.id);
  });

  it("M23: a draft that differs when re-read before publication is refused", async () => {
    const { api } = published();
    const rows = [row(changed())];
    await plan(api, rows);
    api.viewHook = (v) => (v.edition.status === "draft" ? { ...v, content: retitled(BASE.lesson, "Autre chose") } : v);
    expect(await refusal(publishCorrect(api.call, rows, words))).toBe("2026-11-13/GS:conflict:draft_differs");
    expect(api.events).toEqual([]);
  });

  it("M19: an edition that is not visible after publication is reported", async () => {
    const { api, v1 } = published();
    const rows = [row(changed())];
    await plan(api, rows);
    api.viewHook = (v) => (v.edition.status === "published" && v.edition.id !== v1.id ? { ...v, routeVisibleEditionId: v1.id } : v);
    expect(await refusal(publishCorrect(api.call, rows, words))).toBe("2026-11-13/GS:not_visible_after_correction");
  });
});

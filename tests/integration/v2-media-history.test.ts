/**
 * TEKA-V2-P07A historical media preservation (docs/v2-phase07a/MEDIA-HISTORY.md), on ONE disposable database
 * teka_test_p07a_media_<hex>, with REAL November content and REAL media roots (local evidence folder, read only):
 *
 *   1. publish the 63 November lessons as they were when media-root-v1 was built (Git 62aeb72), pinned to v1, through
 *      the REAL pilot editorial route with the publish tool's own logic (scripts/v2/publish-correction.ts);
 *   2. record learner progress through the REAL family route (open, start / answer / advance), completed and in
 *      progress, on the eight editions v5 cannot serve and on two control editions;
 *   3. correct the month to the current tree pinned to media-root-v5 (`--correct`, resume policy closed);
 *   4. reproduce the documented limitation (server on v5 alone): old runs' history shows no media, their files 404;
 *   5. apply the strategy (append-only fixture store [v5, v1], built by docs/v2-phase06/tools/build-media-store.py):
 *      every edition ever published resolves (scripts/v2/media-history-check.ts), old history sessions get their
 *      pinned media, the old bytes are served by the daily media route and hash to the pinned digest;
 *   6. learner rows (attempts + attempt events) are byte-identical (md5 of every row) before the correction, after it,
 *      on v5 alone and under the store.
 * Only then, as a documented last step, the closed policy is shown: a write on the in-progress v1 run is refused
 * (409 lesson_not_available) and the run is ended as-is.
 *
 * Skipped unless TEKA_P07A_STORE names the built store (manifests.txt = v5 then v1) and the November evidence folder
 * exists (TEKA_P07A_NOVEMBER, default the owner's local evidence folder). TEKA_P07A_EVIDENCE (optional): a new JSON
 * file receiving the fingerprints and counts. All accounts and households are FICTIONAL.
 */
import { createHash } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import * as enrollmentRoute from "@/app/api/v2/foundation/children/[childId]/enrollment/route";
import * as pilotRoute from "@/app/api/v2/pilot/children/[childId]/route";
import * as pilotEditorialRoute from "@/app/api/v2/pilot/editorial/[[...path]]/route";
import * as dailyMediaRoute from "@/app/api/v2/pilot/media/[sha256]/route";
import type { LibraryView } from "@/components/v2/pilot-library/types";
import { json as jsonResponse } from "@/server/http/problem";
import { withActor } from "@/server/http/route";
import { learningAbort } from "@/server/learning/http";
import { canonicalJson } from "@/server/v2/pilot/authoring";
import { PILOT_FIXTURE_DAY_ENV } from "@/server/v2/pilot/fixture-day";
import { pilotLibraryView } from "@/server/v2/pilot/library";
import { PILOT_MEDIA_FIXTURE_MANIFESTS_ENV, PILOT_MEDIA_ROOT_ENV } from "@/server/v2/pilot/media";
import { mediaRefKey } from "@/shared/contracts/v2/media";
import { checkPilotAnswer, pilotMediaUses, type PilotActivity, type PilotAnswer, type PilotLesson } from "@/shared/contracts/v2/pilot";
import { PILOT_FIXTURE_CALENDAR_PROFILE_ID, pilotChildViewWire, pilotOpenResultWire, pilotTransitionOutcomeWire } from "@/shared/contracts/v2/pilot-transport";
import { runMediaHistoryCheck } from "../../scripts/v2/media-history-check";
import { indexOfManifest, monthCandidateFiles, pinCandidates, type PinnedCandidate } from "../../scripts/v2/media-history";
import { CorrectionRefusal, planCorrect, publishCorrect, type Call, type CorrectionRow, type Defaults, type EditionSummary, type Lookup, type ResumeRequest } from "../../scripts/v2/publish-correction";
import { closeTrackedClients, fx, isolatedWorld, stepUp } from "./helpers/editorial";
import { resetRateLimits } from "./helpers/flows";
import { child, P, req, type Adult } from "./helpers/learning";

const ROOT = path.resolve(import.meta.dirname, "../..");
const NOVEMBER = process.env.TEKA_P07A_NOVEMBER ?? "/Users/Apple/Documents/AppDev/Flutter/teka_edu-evidence/v2-november-2026";
const STORE = process.env.TEKA_P07A_STORE ?? "";
const EVIDENCE = process.env.TEKA_P07A_EVIDENCE ?? "";
const V1_ROOT = path.join(NOVEMBER, "media-root-v1");
const V5_ROOT = path.join(NOVEMBER, "media-root-v5");
/** The tree media-root-v1 was built from (STATUS.md phase C; content identical up to 8e7d9a2^). */
const V1_CONTENT_REV = "62aeb72";
const RELEASE = "fixture-v2-p07a-media";
const YEAR = "2026-2027";
const CLOSED: ResumeRequest = { policy: "closed", defects: null };
const WORDS = { ownerWords: () => "[FICTIF] Fixture privée P07A. Contrôles automatiques seulement : aucune relecture humaine du contenu." };
/** The eight v1 editions media-root-v5 cannot serve (docs/v2-phase07a/evidence/affected-editions.json). */
const AFFECTED = ["2026-11-05/MS", "2026-11-06/MS", "2026-11-11/GS", "2026-11-13/GS", "2026-11-19/MS", "2026-11-25/GS", "2026-11-26/PS", "2026-11-27/MS"];
/** Learner progress: completed unless listed as in progress; two control slots v5 serves. */
const PLAYED = [...AFFECTED, "2026-11-02/GS", "2026-11-02/PS"];
const IN_PROGRESS = new Set(["2026-11-06/MS", "2026-11-25/GS"]);
const HISTORY_DAY = "2026-11-30";

const ready = STORE !== "" && existsSync(path.join(STORE, "manifests.txt")) && existsSync(path.join(V1_ROOT, "manifest.json")) && existsSync(path.join(V5_ROOT, "manifest.json"));
const sha = (b: Uint8Array | string) => createHash("sha256").update(b).digest("hex");

/** The answer checkPilotAnswer grades "correct" (asserted), from the activity's own parameters. */
function correctAnswer(a: PilotActivity): PilotAnswer {
  let ans: PilotAnswer;
  switch (a.kind) {
    case "listen_and_choose":
      ans = { kind: a.kind, choiceKey: a.params.correctKey };
      break;
    case "sort_by_group":
      ans = { kind: a.kind, assignments: a.params.items.map((i) => ({ itemKey: i.key, groupKey: i.groupKey })) };
      break;
    case "compare_quantities": {
      const sorted = [...a.params.groups].sort((x, y) => x.quantity - y.quantity);
      ans = { kind: a.kind, groupKey: (a.params.target === "most" ? sorted[sorted.length - 1] : sorted[0])!.key };
      break;
    }
    case "order_sequence":
      ans = { kind: a.kind, orderedKeys: a.params.items.map((i) => i.key) };
      break;
    case "build_collection":
      ans = { kind: a.kind, counts: a.params.targets.map((t) => ({ targetKey: t.key, count: t.count })) };
      break;
    case "match_equal_sets":
      ans = { kind: a.kind, groupKey: a.params.groups.find((g) => g.quantity === a.params.model.quantity)!.key };
      break;
    case "guided_practice":
      ans = { kind: a.kind, done: true };
      break;
  }
  expect(checkPilotAnswer(a, ans)).toBe("correct");
  return ans;
}

type Arranged = { ok: boolean; v1: PinnedCandidate[]; head: PinnedCandidate[] };

describe.skipIf(!ready)("historical media preservation across a correction (November v1 -> v5)", () => {
  const saved = Object.fromEntries(["TEKA_V2_FOUNDATION", PILOT_MEDIA_ROOT_ENV, PILOT_MEDIA_FIXTURE_MANIFESTS_ENV, PILOT_FIXTURE_DAY_ENV].map((k) => [k, process.env[k]]));
  const restoreEnv = () => {
    for (const [k, v] of Object.entries(saved)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
  };
  const serve = (mode: "v1" | "v5" | "store") => {
    delete process.env[PILOT_MEDIA_FIXTURE_MANIFESTS_ENV];
    if (mode === "store") {
      process.env[PILOT_MEDIA_ROOT_ENV] = STORE;
      process.env[PILOT_MEDIA_FIXTURE_MANIFESTS_ENV] = readFileSync(path.join(STORE, "manifests.txt"), "utf8").trim().split("\n").join(",");
    } else process.env[PILOT_MEDIA_ROOT_ENV] = mode === "v1" ? V1_ROOT : V5_ROOT;
  };
  afterAll(restoreEnv);

  const box = isolatedWorld("p07a_media", async (w): Promise<Arranged> => {
    const ok = (await fx<{ ok: boolean }>(w.t, "select to_regnamespace('teka_v2_pilot') is not null as ok"))[0]!.ok;
    if (!ok) return { ok, v1: [], head: [] };
    const v1 = await pinCandidates(monthCandidateFiles(ROOT, "november", V1_CONTENT_REV), await indexOfManifest(path.join(V1_ROOT, "manifest.json")));
    const head = await pinCandidates(monthCandidateFiles(ROOT, "november", null), await indexOfManifest(path.join(V5_ROOT, "manifest.json")));
    process.env.TEKA_V2_FOUNDATION = "fixture";
    serve("v1");
    const y = (await fx<{ s: string; e: string }>(w.t, "select start_date::text as s, end_date::text as e from teka_v2.academic_year where id = $1", [YEAR]))[0]!;
    await fx(w.t, "insert into teka_v2.curriculum_release (id, academic_year_id, year_start, year_end, label) values ($1, $2, $3, $4, 'Release FICTIVE P07A')", [RELEASE, YEAR, y.s, y.e]);
    const objectives = new Map<string, string>();
    for (const c of [...v1, ...head]) for (const a of c.content.activities) objectives.set(a.objectiveId, c.grade);
    for (const [id, grade] of objectives) {
      await fx(w.t, "insert into teka_v2.objective (id, grade_code) values ($1, $2)", [id, grade]);
      await fx(w.t, "insert into teka_v2.objective_version (objective_id, grade_code, version_no, release_id, family, statement) values ($1, $2, 1, $3, 'fixture', 'Objectif FICTIF')", [id, grade, RELEASE]);
    }
    const settings = readFileSync(path.join(ROOT, "content/v2/foundations/calendar-drc-2026-2027.json"), "utf8");
    await fx(w.t, "insert into teka_v2.calendar_profile (id, academic_year_id, label) values ($1, $2, 'Calendrier FICTIF P07A')", [PILOT_FIXTURE_CALENDAR_PROFILE_ID, YEAR]);
    await fx(
      w.t,
      `insert into teka_v2.calendar_profile_version (profile_id, version_no, release_id, academic_year_id, year_start, year_end, effective_from, settings, settings_sha256)
       values ($1, 1, $2, $3, $4, $5, $4, $6::jsonb, public.teka_jsonb_sha256($6::jsonb))`,
      [PILOT_FIXTURE_CALENDAR_PROFILE_ID, RELEASE, YEAR, y.s, y.e, settings],
    );
    await fx(w.t, "select teka_v2.publish_release($1)", [RELEASE]);
    await fx(
      w.t,
      "insert into teka_v2.runtime_toggle (id, staff_draft_read, published_read, family_enrollment_write) values (1, true, true, true) on conflict (id) do update set staff_draft_read = true, published_read = true, family_enrollment_write = true",
    );
    await fx(w.t, "update teka_v2_pilot.runtime_toggle set staff_editorial = true, family_read = true, family_progress = true where id = 1");
    return { ok, v1, head };
  });

  /* ---------------------------------------------------------------- editorial (the tool's logic, real route) */

  const call: Call = async (method, route, expected, body) => {
    const p = `/api/v2/pilot/editorial${route}`;
    // 07-C: each publication / withdrawal consumes one fresh step-up proof of the owner's session (migration 0029).
    // 63 publications in a row exceed the per-adult step-up rate limit (by design: batch publishing is an owner decision,
    // 07-C). On this disposable fixture database only, the counter is cleared before each proof; the limit itself and
    // the one-proof-per-publication rule are unchanged.
    if (method === "POST" && /\/(publication|withdrawal)$/.test(route)) {
      await fx(box.w.t, "delete from public.auth_rate_limit");
      await stepUp(box.w, box.w.owner);
    }
    const cookie = box.w.owner.cookie;
    const r = method === "GET" ? await pilotEditorialRoute.GET(req("GET", p, { cookie })) : await pilotEditorialRoute.POST(req("POST", p, { cookie, body }));
    const data = (await r.clone().json()) as Record<string, unknown>;
    if (r.status !== expected) throw new CorrectionRefusal(`http:${method}:${r.status}:${String(data.code)}:${JSON.stringify(data.errors ?? data.issues ?? "").slice(0, 300)}`);
    return data;
  };
  const exact = async (q: string) => ((await call("GET", `?${q}`, 200)) as { editions: EditionSummary[] }).editions;
  const lookup: Lookup = {
    onDay: async (g, d) => (await exact(`date=${d}&grade=${g}`)).filter((e) => e.gradeCode === g && e.assignmentDate === d),
    keyed: async (k) => (await exact(`lessonKey=${encodeURIComponent(k)}`)).filter((e) => e.lessonKey === k),
  };
  const defaultsFor = async (grade: string): Promise<Defaults> => {
    const ref = (await call("GET", `/reference/${grade}`, 200)) as { suggested: { calendar: { profileId: string; versionNo: number } } };
    return { calendar: { profileId: ref.suggested.calendar.profileId, versionNo: ref.suggested.calendar.versionNo }, sourceReleaseId: null };
  };
  const rowsOf = (cs: readonly PinnedCandidate[]): CorrectionRow[] =>
    cs.map((c) => ({ slot: c.slot, date: c.date, grade: c.grade, lessonKey: `pilot.november.${c.lessonId}`, content: c.content, contentCanonical: canonicalJson(c.content) }));

  /* ---------------------------------------------------------------- family (real route) */

  const st: {
    oldId: Map<string, string>;
    newId: Map<string, string>;
    lesson: Map<string, PilotLesson>;
    child: Record<string, string>;
    fp: Record<string, unknown>;
    evidence: Record<string, unknown>;
  } = { oldId: new Map(), newId: new Map(), lesson: new Map(), child: {}, fp: {}, evidence: {} };
  const parent = (): Adult => box.w.parentA;
  const onDay = (d: string) => {
    process.env[PILOT_FIXTURE_DAY_ENV] = d;
  };
  const post = (cid: string, b: unknown) => pilotRoute.POST(req("POST", `/api/v2/pilot/children/${cid}`, { cookie: parent().cookie, body: b }), P({ childId: cid }));
  const viewOf = async (cid: string, lessonVersionId: string | null) => {
    const q = lessonVersionId ? `?lessonVersionId=${lessonVersionId}` : "";
    const r = await pilotRoute.GET(req("GET", `/api/v2/pilot/children/${cid}${q}`, { cookie: parent().cookie }), P({ childId: cid }));
    expect(r.status).toBe(200);
    return pilotChildViewWire.parse(await r.json());
  };
  const mediaGet = (cid: string, digest: string) => dailyMediaRoute.GET(req("GET", `/api/v2/pilot/media/${digest}?child=${cid}`, { cookie: parent().cookie }), P({ sha256: digest }));
  const libraryOf = async (cid: string): Promise<LibraryView> => {
    const r = await withActor(req("GET", `/app/pilote/${cid}/bibliotheque`, { cookie: parent().cookie }), async (actor, ctx) => jsonResponse(200, await pilotLibraryView(ctx.tx, actor, cid)), { abort: learningAbort });
    expect(r.status).toBe(200);
    return (await r.json()) as LibraryView;
  };

  async function play(cid: string, editionId: string, lesson: PilotLesson, complete: boolean): Promise<string> {
    const o = await post(cid, { type: "open", lessonVersionId: editionId });
    expect([200, 201]).toContain(o.status);
    let s = pilotOpenResultWire.parse(await o.json()).session.snapshot as { key: string; revision: number; sequence: number; stage: string };
    const send = async (transition: Record<string, unknown>) => {
      const r = await post(cid, { type: "transition", request: { key: s.key, revision: s.revision, sequence: s.sequence + 1, transition } });
      expect(r.status, JSON.stringify(await r.clone().json()).slice(0, 300)).toBe(200);
      s = pilotTransitionOutcomeWire.parse(await r.json()).outcome.snapshot;
    };
    for (const a of complete ? lesson.activities : lesson.activities.slice(0, 1)) {
      await send({ type: "start", activityKey: a.key });
      await send({ type: "answer", activityKey: a.key, answer: correctAnswer(a) });
      await send({ type: "advance", activityKey: a.key });
    }
    if (complete) expect(s.stage).toBe("complete");
    else expect(s.stage).not.toBe("complete");
    return s.key;
  }

  /** md5 over every learner row (attempts, attempt events), plus counts per state. */
  async function fingerprint(): Promise<{ attempts: number; attemptsMd5: string; events: number; eventsMd5: string; states: Record<string, number> }> {
    const a = (await fx<{ n: number; h: string }>(box.w.t, "select count(*)::int as n, md5(coalesce(string_agg(t::text, '|' order by t.id), '')) as h from teka_v2_pilot.lesson_attempt t"))[0]!;
    const e = (await fx<{ n: number; h: string }>(box.w.t, "select count(*)::int as n, md5(coalesce(string_agg(t::text, '|' order by t::text), '')) as h from teka_v2_pilot.attempt_event t"))[0]!;
    const s = await fx<{ state: string; n: number }>(box.w.t, "select state, count(*)::int as n from teka_v2_pilot.lesson_attempt group by state order by state");
    return { attempts: a.n, attemptsMd5: a.h, events: e.n, eventsMd5: e.h, states: Object.fromEntries(s.map((r) => [r.state, r.n])) };
  }

  /** Every media use of an old (v1) edition as the child's history session gets it. */
  async function historyMedia(slot: string): Promise<{ uses: number; delivered: number; pinnedMatch: boolean }> {
    const [, grade] = slot.split("/");
    const id = st.oldId.get(slot)!;
    const v = await viewOf(st.child[grade!]!, id);
    expect(v.session?.lessonVersionId).toBe(id);
    const lesson = st.lesson.get(slot)!;
    const uses = pilotMediaUses(lesson);
    const m = v.session!.media;
    const all: Record<string, { src: string }> = { ...m.illustrations, ...m.audio };
    const pinnedMatch = uses.every((u) => all[mediaRefKey(u.ref)]?.src.startsWith(`/api/v2/pilot/media/${u.ref.sha256}?`) === true);
    return { uses: new Set(uses.map((u) => mediaRefKey(u.ref))).size, delivered: Object.keys(all).length, pinnedMatch };
  }

  const checkStore = (mode: "v5" | "store") =>
    runMediaHistoryCheck(box.w.t.fixtureUrl, mode === "store" ? { fixtureRoot: STORE, manifests: readFileSync(path.join(STORE, "manifests.txt"), "utf8").trim().split("\n") } : { fixtureRoot: V5_ROOT });

  /* ---------------------------------------------------------------- steps */

  it("1. publishes the 63 v1-era November lessons pinned to media-root-v1 (tool logic, real route)", { timeout: 900_000 }, async (ctx) => {
    ctx.skip(!box.s.ok, "teka_v2_pilot absent");
    expect(box.s.v1).toHaveLength(63);
    serve("v1");
    const rows = rowsOf(box.s.v1);
    await planCorrect(call, rows, lookup, defaultsFor, CLOSED, [await indexOfManifest(path.join(V1_ROOT, "manifest.json"))]);
    expect(rows.every((r) => r.status === "to_create")).toBe(true);
    await publishCorrect(call, rows, WORDS);
    expect(rows.every((r) => r.status === "published" && r.versionNo === 1)).toBe(true);
    for (const r of rows) st.oldId.set(r.slot, r.id!);
    for (const c of box.s.v1) st.lesson.set(c.slot, c.content);
    st.evidence.v1Publication = { rows: rows.length, statuses: { published: rows.length } };
  });

  it("2. records learner progress through the real family route (8 affected editions + 2 controls)", { timeout: 600_000 }, async (ctx) => {
    ctx.skip(!box.s.ok || st.oldId.size !== 63, "step 1 did not run");
    serve("v1");
    const w = box.w;
    for (const grade of ["PS", "MS", "GS"] as const) {
      const cid = await child(w, w.parentA, w.hidA, `Enfant Historique ${({ PS: "Petit", MS: "Moyen", GS: "Grand" } as const)[grade]}`, grade === "GS" ? "GS" : "PS");
      const r = await enrollmentRoute.POST(
        req("POST", `/api/v2/foundation/children/${cid}/enrollment`, {
          cookie: w.parentA.cookie,
          body: { gradeCode: grade, academicYear: YEAR, calendar: { profileId: PILOT_FIXTURE_CALENDAR_PROFILE_ID, versionNo: 1 }, startDate: null },
        }),
        P({ childId: cid }),
      );
      expect(r.status, JSON.stringify(await r.clone().json()).slice(0, 300)).toBe(201);
      st.child[grade] = cid;
    }
    for (const slot of PLAYED) {
      await resetRateLimits(w.h);
      const [date, grade] = slot.split("/");
      onDay(date!);
      await play(st.child[grade!]!, st.oldId.get(slot)!, st.lesson.get(slot)!, !IN_PROGRESS.has(slot));
    }
    // Under v1 every played edition's history carries all its media.
    onDay(HISTORY_DAY);
    for (const slot of PLAYED) {
      const h = await historyMedia(slot);
      expect(h.pinnedMatch, slot).toBe(true);
      expect(h.delivered, slot).toBe(h.uses);
    }
    st.fp.afterProgress = await fingerprint();
    expect(st.fp.afterProgress).toMatchObject({ attempts: PLAYED.length, states: { completed: PLAYED.length - IN_PROGRESS.size, in_progress: IN_PROGRESS.size } });
  });

  it("3. corrects the month to the current tree pinned to media-root-v5 (--correct, closed); learner rows unchanged", { timeout: 900_000 }, async (ctx) => {
    ctx.skip(!st.fp.afterProgress, "step 2 did not run");
    serve("v5");
    const rows = rowsOf(box.s.head);
    await planCorrect(call, rows, lookup, defaultsFor, CLOSED, [await indexOfManifest(path.join(V5_ROOT, "manifest.json"))]);
    const plan = rows.reduce<Record<string, number>>((m, r) => ((m[r.status!] = (m[r.status!] ?? 0) + 1), m), {});
    for (const slot of AFFECTED) expect(rows.find((r) => r.slot === slot)?.status, slot).toBe("to_correct");
    await publishCorrect(call, rows, WORDS);
    for (const r of rows) st.newId.set(r.slot, r.id!);
    const superseded = await fx<{ n: number }>(box.w.t, "select count(*)::int as n from teka_v2_pilot.edition_event where kind = 'superseded' and resume_policy = 'closed'");
    st.evidence.correction = { plan, superseded: superseded[0]!.n };
    st.fp.afterCorrection = await fingerprint();
    expect(st.fp.afterCorrection).toEqual(st.fp.afterProgress);
  });

  it("4. limitation reproduced on v5 alone: the 8 v1 editions do not resolve; history shows no media; old bytes 404", { timeout: 600_000 }, async (ctx) => {
    ctx.skip(!st.fp.afterCorrection, "step 3 did not run");
    serve("v5");
    const report = await checkStore("v5");
    const bad = report.results.filter((r) => r.issues.length > 0).map((r) => `${r.date}/${r.grade}`);
    expect(bad.sort()).toEqual([...AFFECTED].sort());
    expect(report.results.filter((r) => r.issues.length > 0).every((r) => r.versionNo === 1 && r.state === "superseded" && r.attempts === 1)).toBe(true);
    onDay(HISTORY_DAY);
    const history: Record<string, unknown> = {};
    for (const slot of AFFECTED) {
      const h = await historyMedia(slot);
      expect(h.delivered, slot).toBe(0); // all-or-nothing: the player falls back to the French text only
      history[slot] = h;
    }
    for (const slot of ["2026-11-02/GS", "2026-11-02/PS"]) expect((await historyMedia(slot)).pinnedMatch, slot).toBe(true);
    const oldOnly = pilotMediaUses(st.lesson.get("2026-11-11/GS")!).find((u) => mediaRefKey(u.ref) === "MED2-NOV-V-GS-1111-3-INTRO@1")!.ref.sha256;
    const r = await mediaGet(st.child.GS!, oldOnly);
    expect(r.status).toBe(404);
    // The in-progress v1 run of 25 Nov was superseded with resume « closed »: since 0028 (07-B.1 TD-3,
    // docs/v2-phase07b1/enrollment/README.md) it is no longer offered; its day offers the visible v5 successor instead.
    onDay("2026-11-25");
    const day = await viewOf(st.child.GS!, null);
    expect(day.plans.map((p) => p.lessonVersionId)).not.toContain(st.oldId.get("2026-11-25/GS"));
    expect(day.plans.map((p) => p.lessonVersionId)).toContain(st.newId.get("2026-11-25/GS"));
    st.evidence.v5Alone = {
      editions: report.editions,
      resolved: report.resolved,
      unresolved: report.unresolved,
      withAttemptsUnresolved: report.withAttemptsUnresolved,
      unresolvedSlots: bad,
      historyMediaDelivered: history,
      oldDigestDailyRoute: { digest: oldOnly, status: r.status },
    };
    st.fp.onV5 = await fingerprint();
    expect(st.fp.onV5).toEqual(st.fp.afterProgress);
  });

  it("5. strategy: the append-only store [v5, v1] serves every edition ever published, old history and old bytes", { timeout: 600_000 }, async (ctx) => {
    ctx.skip(!st.fp.onV5, "step 4 did not run");
    serve("store");
    const report = await checkStore("store");
    expect(report.unresolved, JSON.stringify(report.results.filter((r) => r.issues.length > 0).slice(0, 3))).toBe(0);
    expect(report.editions).toBe(63 + (st.evidence.correction as { plan: Record<string, number> }).plan.to_correct!);
    const byManifest = report.results.reduce<Record<string, number>>((m, r) => ((m[`${r.state}:${r.manifest}`] = (m[`${r.state}:${r.manifest}`] ?? 0) + 1), m), {});
    for (const slot of AFFECTED) expect(report.results.find((r) => `${r.date}/${r.grade}` === slot && r.versionNo === 1)?.manifest, slot).toBe(1);
    expect(report.results.filter((r) => r.state === "visible").every((r) => r.manifest === 0)).toBe(true);
    onDay(HISTORY_DAY);
    const history: Record<string, unknown> = {};
    for (const slot of PLAYED) {
      const h = await historyMedia(slot);
      expect(h.pinnedMatch, slot).toBe(true);
      expect(h.delivered, slot).toBe(h.uses);
      history[slot] = h;
    }
    // The old bytes themselves, through the daily media route, under the child's own history grant.
    const served: Record<string, { status: number; bodySha256: string }> = {};
    for (const slot of AFFECTED) {
      const [, grade] = slot.split("/");
      for (const u of pilotMediaUses(st.lesson.get(slot)!).filter((x) => x.kind === "audio").slice(0, 1)) {
        const r = await mediaGet(st.child[grade!]!, u.ref.sha256);
        const body = new Uint8Array(await r.arrayBuffer());
        expect(r.status, slot).toBe(200);
        expect(sha(body), slot).toBe(u.ref.sha256);
        served[`${slot} ${mediaRefKey(u.ref)}`] = { status: r.status, bodySha256: sha(body) };
      }
    }
    const oldOnly = pilotMediaUses(st.lesson.get("2026-11-11/GS")!).find((u) => mediaRefKey(u.ref) === "MED2-NOV-V-GS-1111-3-INTRO@1")!.ref.sha256;
    const r = await mediaGet(st.child.GS!, oldOnly);
    const body = new Uint8Array(await r.arrayBuffer());
    expect([r.status, sha(body)]).toEqual([200, oldOnly]);
    // Another child of the household who never played it gets nothing (the grant is per child, unchanged).
    expect((await mediaGet(st.child.PS!, oldOnly)).status).toBe(404);
    // The in-progress v1 run is offered on its day WITH its v1 media.
    onDay("2026-11-25");
    const day = await viewOf(st.child.GS!, st.oldId.get("2026-11-25/GS")!);
    expect(Object.keys(day.session!.media.audio).length).toBeGreaterThan(0);
    // Library (visible editions only): corrected lessons are listed with their v5 media; status reflects the NEW edition.
    onDay(HISTORY_DAY);
    const lib = await libraryOf(st.child.GS!);
    const corrected = lib.entries.find((e) => e.lessonVersionId === st.newId.get("2026-11-11/GS"));
    expect(corrected?.cover).not.toBeNull();
    const control = lib.entries.find((e) => e.lessonVersionId === st.newId.get("2026-11-02/GS"));
    st.evidence.store = {
      manifests: report.servedManifests,
      editions: report.editions,
      resolved: report.resolved,
      unresolved: report.unresolved,
      withAttempts: report.withAttempts,
      filesVerified: report.bytesChecked,
      resolvedBy: byManifest,
      history,
      oldBytesServed: served,
      oldOnlyDigest: { digest: oldOnly, status: r.status, bodySha256: sha(body) },
      library: { correctedCompletedOnV1Status: corrected?.status, unchangedControlStatus: control?.status, controlSameEdition: st.newId.get("2026-11-02/GS") === st.oldId.get("2026-11-02/GS") },
    };
    st.fp.onStore = await fingerprint();
    expect(st.fp.onStore).toEqual(st.fp.afterProgress);
  });

  it("6. (last, writes) closed policy: a write on the in-progress v1 run is refused and the run is ended as-is", { timeout: 120_000 }, async (ctx) => {
    ctx.skip(!st.fp.onStore, "step 5 did not run");
    serve("store");
    onDay("2026-11-25");
    const cid = st.child.GS!;
    const id = st.oldId.get("2026-11-25/GS")!;
    const v = await viewOf(cid, id);
    const s = v.session!.snapshot as { key: string; revision: number; sequence: number };
    const lesson = st.lesson.get("2026-11-25/GS")!;
    const r = await post(cid, { type: "transition", request: { key: s.key, revision: s.revision, sequence: s.sequence + 1, transition: { type: "start", activityKey: lesson.activities[1]!.key } } });
    const b = (await r.json()) as { code?: string; errors?: { code: string }[] };
    expect([r.status, b.code]).toEqual([409, "lesson_not_available"]);
    const after = await fingerprint();
    st.evidence.closedPolicyWrite = { status: r.status, code: b.code, errors: b.errors, statesAfter: after.states };
    // The day now offers the corrected edition.
    const day = await viewOf(cid, null);
    expect(day.plans.map((p) => p.lessonVersionId)).toEqual([st.newId.get("2026-11-25/GS")]);
    await closeTrackedClients();
  });

  it("writes the evidence file (fingerprints, counts, digests)", (ctx) => {
    ctx.skip(!st.fp.onStore || EVIDENCE === "", "no evidence requested");
    const out = {
      database: box.w.t.name,
      v1ContentRevision: V1_CONTENT_REV,
      manifests: {
        v1: sha(readFileSync(path.join(V1_ROOT, "manifest.json"))),
        v5: sha(readFileSync(path.join(V5_ROOT, "manifest.json"))),
        store: readFileSync(path.join(STORE, "manifests.txt"), "utf8").trim().split("\n"),
      },
      played: PLAYED,
      inProgress: [...IN_PROGRESS],
      fingerprints: st.fp,
      ...st.evidence,
    };
    writeFileSync(EVIDENCE, JSON.stringify(out, null, 2) + "\n", { flag: "wx" });
  });
});

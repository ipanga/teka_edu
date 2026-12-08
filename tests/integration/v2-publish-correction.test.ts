/**
 * The publish tool's correction mode (docs/v2-december/tools/publish-december.mjs --correct; logic in
 * scripts/v2/publish-correction.ts; review 06-C N-1/N-2/N-3) against the REAL pilot editorial route handler on a
 * disposable PostgreSQL database (real MFA staff session of an editorial owner, the 0025 guards and supersession
 * trigger). The tool's HTTP client is replaced by an adapter around the route handler; the decisions are the tool's.
 *
 * Covered: first publication (v1) in correction mode; a run opened on v1; correction to v2 with the default resume
 * policy "closed" (v1 superseded, v2 visible, the v1 attempt kept and only endable as-is); a rerun is a no-op;
 * resume_allowed refused when the old edition's media are not served; wrong grade, date, key or calendar refused with
 * nothing written; (phase F2, verification 06-C V-1/V-4) resume_allowed refused when the old ref survives only as @2
 * with the same bytes (the server's own resolution rule), and one run mixing a first publication and a correction.
 * Gate and privileged fixtures as in v2-pilot-editorial.test.ts (fictional release, objectives,
 * calendar, toggles; a fictional enrollment and attempt inserted by the local superuser of THIS database only).
 */
import { createHash, randomUUID } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, afterEach, describe, expect, it, vi, type TestContext } from "vitest";
import * as pilotRoute from "@/app/api/v2/pilot/editorial/[[...path]]/route";
import { canonicalJson } from "@/server/v2/pilot/authoring";
import { buildPilotMediaIndex } from "@/server/v2/pilot/media";
import { pilotLesson } from "@/shared/contracts/v2/pilot";
import {
  CorrectionRefusal,
  planCorrect,
  publishCorrect,
  type Call,
  type CorrectionRow,
  type Defaults,
  type EditionSummary,
  type Lookup,
  type ServedIndexes,
  type ResumeRequest,
} from "../../scripts/v2/publish-correction";
import { closeTrackedClients, fx, isolatedWorld, json, stepUp } from "./helpers/editorial";
import { req } from "./helpers/learning";

const ROOT = path.resolve(import.meta.dirname, "../..");
const RELEASE = "fixture-v2-p06c-correct";
const PROFILE = "drc-preschool-2026-2027";
const DAY = "2026-09-03";
const KEY = "pilot.correction.test-ps";
const OBJECTIVES = [
  ["LAN.VOC.PS.01", "PS"],
  ["LAN.VOC.MS.02", "MS"],
  ["MAT.CARD.GS.01", "GS"],
] as const;
const CLOSED: ResumeRequest = { policy: "closed", defects: null };
const WORDS = { ownerWords: () => "[FICTIF] Fixture privée. Contrôles automatiques seulement : aucune relecture humaine du contenu." };

const saved = { flag: process.env.TEKA_V2_FOUNDATION, media: process.env.TEKA_V2_PILOT_MEDIA_ROOT };
let mediaDir = "";
let bumpedDir = "";
afterEach(async () => {
  await closeTrackedClients();
  vi.useRealTimers();
});
afterAll(() => {
  for (const [k, v] of [
    ["TEKA_V2_FOUNDATION", saved.flag],
    ["TEKA_V2_PILOT_MEDIA_ROOT", saved.media],
  ] as const) {
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }
  for (const d of [mediaDir, bumpedDir]) if (d) rmSync(d, { recursive: true, force: true });
});

type Asset = { mediaId: string; version: number; sha256: string };
/** A fictional manifest of every requested pilot media (digests derived from the ref, never from real bytes). */
function writeManifest(dir: string, bumpVersion = false): Asset[] {
  const requests = (JSON.parse(readFileSync(path.join(ROOT, "content/v2/pilot/media-requests.json"), "utf8")) as {
    requests: { mediaId: string; version: number; kind: "audio" | "illustration"; altFr?: string; transcriptFr?: string }[];
  }).requests;
  const sha = (id: string, v: number) => createHash("sha256").update(`fixture-bytes:${id}@${v}`).digest("hex");
  const assets = requests.map((r) => ({ ...r, version: bumpVersion ? r.version + 1 : r.version })).map((r) =>
    r.kind === "illustration"
      ? { mediaId: r.mediaId, version: r.version, sha256: sha(r.mediaId, bumpVersion ? r.version - 1 : r.version), bytes: 2048, releaseEligibility: "isolated_evaluation_only", kind: "illustration", mime: "image/png", altFr: r.altFr, widthPx: 512, heightPx: 512 }
      : { mediaId: r.mediaId, version: r.version, sha256: sha(r.mediaId, bumpVersion ? r.version - 1 : r.version), bytes: 4096, releaseEligibility: "isolated_evaluation_only", kind: "audio", mime: "audio/mpeg", transcriptFr: r.transcriptFr, durationMs: 1500 },
  );
  writeFileSync(path.join(dir, "manifest.json"), JSON.stringify({ schema: "teka-v2-pilot-media/1", assets }));
  return assets;
}
/** The served manifest(s), as the server's own index (buildPilotMediaIndex). */
const servedFrom = async (...dirs: string[]): Promise<ServedIndexes> =>
  Promise.all(dirs.map(async (d) => buildPilotMediaIndex(JSON.parse(readFileSync(path.join(d, "manifest.json"), "utf8")), d)));

type Arranged = { hasPilot: boolean; cpv: string; ys: string; ye: string; assets: Asset[] };

describe("publish tool correction mode through the real editorial route", () => {
  const box = isolatedWorld("p06ccor", async (w): Promise<Arranged> => {
    const hasPilot = (await fx<{ ok: boolean }>(w.t, "select to_regnamespace('teka_v2_pilot') is not null as ok"))[0]!.ok;
    if (!hasPilot) return { hasPilot, cpv: "", ys: "", ye: "", assets: [] };
    mediaDir = mkdtempSync(path.join(tmpdir(), "teka-p06c-media-"));
    const assets = writeManifest(mediaDir);
    // The same bytes under version + 1 only (what media-root-v4 did to 16 November clips).
    bumpedDir = mkdtempSync(path.join(tmpdir(), "teka-p06c-media-bumped-"));
    writeManifest(bumpedDir, true);
    process.env.TEKA_V2_FOUNDATION = "fixture";
    process.env.TEKA_V2_PILOT_MEDIA_ROOT = mediaDir;
    const y = (await fx<{ s: string; e: string }>(w.t, "select start_date::text as s, end_date::text as e from teka_v2.academic_year where id = '2026-2027'"))[0]!;
    await fx(w.t, "insert into teka_v2.curriculum_release (id, academic_year_id, year_start, year_end, label) values ($1, '2026-2027', $2, $3, 'Release FICTIVE 06-C correction')", [RELEASE, y.s, y.e]);
    for (const [id, grade] of OBJECTIVES) {
      await fx(w.t, "insert into teka_v2.objective (id, grade_code) values ($1, $2)", [id, grade]);
      await fx(w.t, "insert into teka_v2.objective_version (objective_id, grade_code, version_no, release_id, family, statement) values ($1, $2, 1, $3, 'fixture', 'Objectif FICTIF')", [id, grade, RELEASE]);
    }
    const settings = readFileSync(path.join(ROOT, "content/v2/foundations/calendar-drc-2026-2027.json"), "utf8");
    await fx(w.t, "insert into teka_v2.calendar_profile (id, academic_year_id, label) values ($1, '2026-2027', 'Calendrier FICTIF 06-C')", [PROFILE]);
    const cpv = (
      await fx<{ id: string }>(
        w.t,
        `insert into teka_v2.calendar_profile_version (profile_id, version_no, release_id, academic_year_id, year_start, year_end, effective_from, settings, settings_sha256)
         values ($1, 1, $2, '2026-2027', $3, $4, $3, $5::jsonb, public.teka_jsonb_sha256($5::jsonb)) returning id::text as id`,
        [PROFILE, RELEASE, y.s, y.e, settings],
      )
    )[0]!.id;
    await fx(w.t, "select teka_v2.publish_release($1)", [RELEASE]);
    await fx(w.t, "insert into teka_v2.runtime_toggle (id, staff_draft_read) values (1, true) on conflict (id) do update set staff_draft_read = true");
    await fx(w.t, "update teka_v2_pilot.runtime_toggle set staff_editorial = true where id = 1");
    return { hasPilot, cpv, ys: y.s, ye: y.e, assets };
  });
  const needsPilot = (ctx: TestContext) => ctx.skip(!box.s.hasPilot, "teka_v2_pilot (migration 0025) absent from this database");

  /** The tool's `call`, through the route handler as the editorial owner (same codes as the tool's HTTP client). */
  const call: Call = async (method, route, expected, body) => {
    const p = `/api/v2/pilot/editorial${route}`;
    // 07-C: each publication / withdrawal consumes one fresh step-up proof of the owner's session (migration 0029).
    if (method === "POST" && /\/(publication|withdrawal)$/.test(route)) await stepUp(box.w, box.w.owner);
    const r = method === "GET" ? await pilotRoute.GET(req("GET", p, { cookie: box.w.owner.cookie })) : await pilotRoute.POST(req("POST", p, { cookie: box.w.owner.cookie, body }));
    const data = await json<Record<string, unknown>>(r);
    if (r.status !== expected) throw new CorrectionRefusal(`http:${method}:${r.status}:${String(data.code)}`);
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
  const st: { reference?: Record<string, unknown>; v1?: string; v2?: string; attempt?: string } = {};
  const row = (titleFr: string | null, over: Partial<CorrectionRow> = {}): CorrectionRow => {
    const content = pilotLesson.parse(titleFr ? { ...st.reference, titleFr } : st.reference);
    return { slot: `${DAY}/PS`, date: DAY, grade: "PS", lessonKey: KEY, content, contentCanonical: canonicalJson(content), ...over };
  };
  const counts = async () => (await fx<{ e: number; v: number }>(box.w.t, "select (select count(*)::int from teka_v2_pilot.lesson_edition) as e, (select count(*)::int from teka_v2_pilot.edition_event) as v"))[0]!;
  async function refusal(p: Promise<unknown>): Promise<string> {
    try {
      await p;
    } catch (e) {
      if (e instanceof CorrectionRefusal) return e.message;
      throw e;
    }
    throw new Error("expected a refusal");
  }

  it("first publication of v1 in correction mode (a fresh route), then a run is opened on v1", async (ctx) => {
    needsPilot(ctx);
    st.reference = ((await call("GET", "/reference/PS", 200)) as { content: Record<string, unknown> }).content;
    const rows = [row(null)];
    await planCorrect(call, rows, lookup, defaultsFor, CLOSED, await servedFrom(mediaDir));
    expect(rows[0]).toMatchObject({ status: "to_create", expectedVersionNo: 1, supersedes: null });
    expect(await counts()).toEqual({ e: 0, v: 0 });
    await publishCorrect(call, rows, WORDS);
    expect(rows[0]).toMatchObject({ status: "published", versionNo: 1 });
    st.v1 = rows[0]!.id!;
    expect(await fx(box.w.t, "select edition_id::text as id from teka_v2_pilot.visible_edition")).toEqual([{ id: st.v1 }]);
    // A fictional enrollment of the world's PS child, and a run in progress on v1 (privileged fixture).
    const w = box.w;
    const enr = (
      await fx<{ id: string }>(
        w.t,
        `insert into teka_v2.child_grade_enrollment (household_id, child_id, grade_code, calendar_profile_version_id, academic_year_id, year_start, year_end, created_by_user_id)
         values ($1, $2, 'PS', $3, '2026-2027', $4, $5, $6) returning id::text as id`,
        [w.hidA, w.psA, box.s.cpv, box.s.ys, box.s.ye, w.parentA.actor.userId],
      )
    )[0]!.id;
    const key = `start${randomUUID().replace(/-/g, "")}`;
    st.attempt = (
      await fx<{ id: string }>(
        w.t,
        `insert into teka_v2_pilot.lesson_attempt (household_id, child_id, enrollment_id, edition_id, grade_code, calendar_profile_version_id, assignment_date, slot,
           start_key, progress, last_mutation_key, last_mutation_sha256, created_by_user_id, last_updated_by_user_id)
         values ($1, $2, $3, $4, 'PS', $5, $6, 1, $7, '{"schema":"teka-v2-pilot-progress/1"}'::jsonb, $7, $8, $9, $9) returning id::text as id`,
        [w.hidA, w.psA, enr, st.v1, box.s.cpv, DAY, key, "a".repeat(64), w.parentA.actor.userId],
      )
    )[0]!.id;
  });

  it("refuses resume_allowed when the old edition's media are not all served; nothing is written", async (ctx) => {
    needsPilot(ctx);
    const before = await counts();
    // V-1: every old digest is still served, but only under @2: the server cannot resolve v1, so resume is refused.
    const bumped = await servedFrom(bumpedDir);
    expect(box.s.assets.every((a) => bumped[0]!.bySha.has(a.sha256))).toBe(true);
    const m = await refusal(planCorrect(call, [row("Les mots du jardin (corrigé)")], lookup, defaultsFor, { policy: "resume_allowed", defects: new Set() }, bumped));
    expect(m).toMatch(new RegExp(`^${DAY}/PS:resume_refused:old_edition_not_playable_from_served_manifests:[1-9][0-9]*:missing:`));
    const flagged = await refusal(planCorrect(call, [row("Les mots du jardin (corrigé)")], lookup, defaultsFor, { policy: "resume_allowed", defects: new Set([`${DAY}/PS`]) }, await servedFrom(mediaDir)));
    expect(flagged).toBe(`${DAY}/PS:resume_refused:content_defect_flagged`);
    expect(await counts()).toEqual(before);
  });

  it("refuses another grade, another date, another key on the route, or another calendar; nothing is written", async (ctx) => {
    needsPilot(ctx);
    const before = await counts();
    const idx = await servedFrom(mediaDir);
    expect(await refusal(planCorrect(call, [row("x", { grade: "MS", slot: `${DAY}/MS` })], lookup, defaultsFor, CLOSED, idx))).toBe(`${DAY}/MS:conflict:lesson_key_used_elsewhere`);
    expect(await refusal(planCorrect(call, [row("x", { date: "2026-09-04", slot: "2026-09-04/PS" })], lookup, defaultsFor, CLOSED, idx))).toBe("2026-09-04/PS:conflict:lesson_key_used_elsewhere");
    expect(await refusal(planCorrect(call, [row("x", { lessonKey: "pilot.correction.other" })], lookup, defaultsFor, CLOSED, idx))).toBe(`${DAY}/PS:conflict:another_lesson_on_day_and_grade`);
    const otherCalendar = async (g: string) => ({ ...(await defaultsFor(g)), calendar: { profileId: PROFILE, versionNo: 2 } });
    expect(await refusal(planCorrect(call, [row("x")], lookup, otherCalendar, CLOSED, idx))).toBe(`${DAY}/PS:correct:visible_edition_unexpected`);
    expect(await counts()).toEqual(before);
  });

  it("corrects v1 to v2 with resume closed: v1 superseded, v2 visible, the v1 run kept and only endable as-is", async (ctx) => {
    needsPilot(ctx);
    const w = box.w;
    const attemptBefore = await fx(w.t, "select edition_id::text as e, revision, state, cursor, progress from teka_v2_pilot.lesson_attempt where id = $1", [st.attempt]);
    const rows = [row("Les mots du jardin (corrigé)")];
    await planCorrect(call, rows, lookup, defaultsFor, CLOSED, await servedFrom(mediaDir));
    expect(rows[0]).toMatchObject({ status: "to_correct", expectedVersionNo: 2, supersedes: st.v1, previousVersionNo: 1, resumePolicy: "closed" });
    await publishCorrect(call, rows, WORDS);
    expect(rows[0]).toMatchObject({ status: "corrected", versionNo: 2 });
    st.v2 = rows[0]!.id!;
    expect(await fx(w.t, "select edition_id::text as id from teka_v2_pilot.visible_edition")).toEqual([{ id: st.v2 }]);
    expect(await fx(w.t, "select kind, resume_policy from teka_v2_pilot.edition_event where edition_id = $1 order by seq", [st.v1])).toEqual([
      { kind: "published", resume_policy: null },
      { kind: "superseded", resume_policy: "closed" },
    ]);
    expect(((await call("GET", `/editions/${st.v1}`, 200)) as { edition: { status: string; visible: boolean } }).edition).toMatchObject({ status: "superseded", visible: false });
    // The run on v1 is kept unchanged; with "closed" it may not progress, only be ended as-is.
    expect(await fx(w.t, "select edition_id::text as e, revision, state, cursor, progress from teka_v2_pilot.lesson_attempt where id = $1", [st.attempt])).toEqual(attemptBefore);
    const k2 = `move${randomUUID().replace(/-/g, "")}`;
    await expect(
      fx(w.t, "update teka_v2_pilot.lesson_attempt set revision = revision + 1, cursor = 1, last_mutation_key = $2, last_mutation_sha256 = $3 where id = $1", [st.attempt, k2, "b".repeat(64)]),
    ).rejects.toThrow(/edition is closed/);
  });

  it("a rerun (or verify) after the correction is a no-op", async (ctx) => {
    needsPilot(ctx);
    const before = await counts();
    const rows = [row("Les mots du jardin (corrigé)")];
    await planCorrect(call, rows, lookup, defaultsFor, CLOSED, await servedFrom(mediaDir));
    expect(rows[0]).toMatchObject({ status: "already_current", id: st.v2, versionNo: 2 });
    await publishCorrect(call, rows, WORDS);
    expect(await counts()).toEqual(before);
    expect(await fx(box.w.t, "select count(*)::int as n from teka_v2_pilot.lesson_attempt where edition_id = $1", [st.v1])).toEqual([{ n: 1 }]);
  });

  it("V-4: one run mixes a first publication (new key) and a correction (v2 -> v3); a verify run is a no-op", async (ctx) => {
    needsPilot(ctx);
    const before = await counts();
    const day2 = "2026-09-04";
    const mixed = () => [row("Les mots du jardin (corrigé 2)"), row("Les mots du jardin (autre jour)", { lessonKey: "pilot.correction.second-day", date: day2, slot: `${day2}/PS` })];
    const rows = mixed();
    await planCorrect(call, rows, lookup, defaultsFor, CLOSED, await servedFrom(mediaDir));
    expect(rows.map((r) => r.status)).toEqual(["to_correct", "to_create"]);
    expect(await counts()).toEqual(before);
    await publishCorrect(call, rows, WORDS);
    expect(rows.map((r) => [r.status, r.versionNo])).toEqual([
      ["corrected", 3],
      ["published", 1],
    ]);
    const visible = (await fx<{ id: string }>(box.w.t, "select edition_id::text as id from teka_v2_pilot.visible_edition")).map((r) => r.id);
    expect(visible.sort()).toEqual([rows[0]!.id!, rows[1]!.id!].sort());
    expect(await fx(box.w.t, "select kind, resume_policy from teka_v2_pilot.edition_event where edition_id = $1 order by seq", [st.v2])).toEqual([
      { kind: "published", resume_policy: "closed" }, // the policy v2's own publication applied to v1
      { kind: "superseded", resume_policy: "closed" },
    ]);
    expect(await fx(box.w.t, "select kind, resume_policy from teka_v2_pilot.edition_event where edition_id = $1 order by seq", [rows[1]!.id])).toEqual([{ kind: "published", resume_policy: null }]);
    expect(await counts()).toEqual({ e: before.e + 2, v: before.v + 3 });
    const again = mixed();
    await planCorrect(call, again, lookup, defaultsFor, CLOSED, await servedFrom(mediaDir));
    expect(again.map((r) => r.status)).toEqual(["already_current", "already_current"]);
    await publishCorrect(call, again, WORDS);
    expect(await counts()).toEqual({ e: before.e + 2, v: before.v + 3 });
  });
});

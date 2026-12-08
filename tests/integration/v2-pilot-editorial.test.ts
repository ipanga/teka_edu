/**
 * TEKA-V2-P03 pilot EDITORIAL workflow (docs/v2-phase03/EDITORIAL.md) on a disposable PostgreSQL 17 database through the
 * REAL route handler /api/v2/pilot/editorial/[[...path]] (real Better Auth sessions, real MFA staff sessions, withActor,
 * request-context transaction as teka_app, the 0025 RLS policies and guard triggers).
 *
 * Gate: TEKA_V2_FOUNDATION=fixture and TEKA_V2_PILOT_MEDIA_ROOT (a temporary directory holding a FICTIONAL
 * "teka-v2-pilot-media/1" manifest; no bytes are needed to validate receipts) are set ONLY inside this file and restored.
 *
 * Labelled privileged fixtures (local superuser of THIS disposable database only, never an authorisation assertion):
 * a fictional published Phase 02 release (objective versions of the three pilot objectives, the DRC 2026-2027 calendar
 * version, one Phase 02 lesson assigned to PS 2026-09-03 slot 2), the teka_v2 staff_draft_read toggle and the pilot
 * staff_editorial toggle. Suites are SKIPPED (reported) on a database without migration 0025.
 */
import { createHash, randomUUID } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, afterEach, describe, expect, it, vi, type TestContext } from "vitest";
import * as pilotRoute from "@/app/api/v2/pilot/editorial/[[...path]]/route";
import { editorialPageAccess } from "@/server/pages/editorial";
import { NextRequest } from "next/server";
import { proxy } from "@/proxy";
import { pilotPageState, publicationReason } from "@/server/v2/pilot/editorial";
import { parsePilotJournalFilters, pilotJournalView, pilotReferenceView } from "@/server/v2/pilot/journal";
import { ORIGIN } from "./helpers/auth-harness";
import { closeTrackedClients, code, fx, isolatedWorld, json, stepUp } from "./helpers/editorial";
import { req } from "./helpers/learning";
import { passwordStep } from "./helpers/mfa";

const ROOT = path.resolve(import.meta.dirname, "../..");
const RELEASE = "fixture-v2-p03-editorial";
const PROFILE = "drc-preschool-2026-2027";
const DAY = "2026-09-03";
const OBJECTIVES = [
  ["LAN.VOC.PS.01", "PS"],
  ["LAN.VOC.MS.02", "MS"],
  ["MAT.CARD.GS.01", "GS"],
] as const;

const saved = { flag: process.env.TEKA_V2_FOUNDATION, media: process.env.TEKA_V2_PILOT_MEDIA_ROOT, env: process.env.TEKA_ENV };
let mediaDir = "";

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
  if (mediaDir) rmSync(mediaDir, { recursive: true, force: true });
});

type Who = { cookie: string } | null;
const cookieOf = (w: Who) => (w ? { cookie: w.cookie } : {});
const pe = {
  get: (who: Who, p: string) => pilotRoute.GET(req("GET", `/api/v2/pilot/editorial${p}`, cookieOf(who))),
  post: (who: Who, p: string, body: unknown, headers: Record<string, string> = {}) => pilotRoute.POST(req("POST", `/api/v2/pilot/editorial${p}`, { ...cookieOf(who), body, headers })),
};

/** A fictional manifest of every requested pilot media (digests derived from the ref, never from real bytes). */
function writeManifest(dir: string): void {
  const requests = (JSON.parse(readFileSync(path.join(ROOT, "content/v2/pilot/media-requests.json"), "utf8")) as {
    requests: { mediaId: string; version: number; kind: "audio" | "illustration"; altFr?: string; transcriptFr?: string }[];
  }).requests;
  const sha = (id: string, v: number) => createHash("sha256").update(`fixture-bytes:${id}@${v}`).digest("hex");
  const assets = requests.map((r) =>
    r.kind === "illustration"
      ? { mediaId: r.mediaId, version: r.version, sha256: sha(r.mediaId, r.version), bytes: 2048, releaseEligibility: "isolated_evaluation_only", kind: "illustration", mime: "image/png", altFr: r.altFr, widthPx: 512, heightPx: 512 }
      : { mediaId: r.mediaId, version: r.version, sha256: sha(r.mediaId, r.version), bytes: 4096, releaseEligibility: "isolated_evaluation_only", kind: "audio", mime: "audio/mpeg", transcriptFr: r.transcriptFr, durationMs: 1500 },
  );
  writeFileSync(path.join(dir, "manifest.json"), JSON.stringify({ schema: "teka-v2-pilot-media/1", assets }));
}

type Arranged = { hasPilot: boolean; cpv: string };

describe("pilot editorial workflow (one fictional world)", () => {
  const box = isolatedWorld("p03ed", async (w): Promise<Arranged> => {
    const hasPilot = (await fx<{ ok: boolean }>(w.t, "select to_regnamespace('teka_v2_pilot') is not null as ok"))[0]!.ok;
    if (!hasPilot) return { hasPilot, cpv: "" };
    mediaDir = mkdtempSync(path.join(tmpdir(), "teka-p03-media-"));
    writeManifest(mediaDir);
    process.env.TEKA_V2_FOUNDATION = "fixture";
    process.env.TEKA_V2_PILOT_MEDIA_ROOT = mediaDir;
    const y = (await fx<{ s: string; e: string }>(w.t, "select start_date::text as s, end_date::text as e from teka_v2.academic_year where id = '2026-2027'"))[0]!;
    await fx(w.t, "insert into teka_v2.curriculum_release (id, academic_year_id, year_start, year_end, label) values ($1, '2026-2027', $2, $3, 'Release FICTIVE P03 éditorial')", [RELEASE, y.s, y.e]);
    for (const [id, grade] of OBJECTIVES) {
      await fx(w.t, "insert into teka_v2.objective (id, grade_code) values ($1, $2)", [id, grade]);
      await fx(w.t, "insert into teka_v2.objective_version (objective_id, grade_code, version_no, release_id, family, statement) values ($1, $2, 1, $3, 'fixture', 'Objectif FICTIF du pilote')", [id, grade, RELEASE]);
    }
    const settings = readFileSync(path.join(ROOT, "content/v2/foundations/calendar-drc-2026-2027.json"), "utf8");
    await fx(w.t, "insert into teka_v2.calendar_profile (id, academic_year_id, label) values ($1, '2026-2027', 'Calendrier FICTIF P03')", [PROFILE]);
    const cpv = (
      await fx<{ id: string }>(
        w.t,
        `insert into teka_v2.calendar_profile_version (profile_id, version_no, release_id, academic_year_id, year_start, year_end, effective_from, settings, settings_sha256)
         values ($1, 1, $2, '2026-2027', $3, $4, $3, $5::jsonb, public.teka_jsonb_sha256($5::jsonb)) returning id::text as id`,
        [PROFILE, RELEASE, y.s, y.e, settings],
      )
    )[0]!.id;
    // A Phase 02 lesson occupying PS 2026-09-03 slot 2 (the pilot must not publish over it).
    await fx(w.t, "insert into teka_v2.lesson (id, grade_code) values ('FIX-P03-PS-0001', 'PS')");
    const content = JSON.stringify({ schema: "teka-v2-lesson/1", titleFr: "Leçon Phase 02 FICTIVE" });
    const lv = (
      await fx<{ id: string }>(
        w.t,
        `insert into teka_v2.lesson_version (lesson_id, grade_code, version_no, release_id, template_ref, schema_ref, content, content_sha256)
         values ('FIX-P03-PS-0001', 'PS', 1, $1, 'listen-and-choose/1', 'teka-v2-lesson/1', $2::jsonb, public.teka_jsonb_sha256($2::jsonb)) returning id::text as id`,
        [RELEASE, content],
      )
    )[0]!.id;
    await fx(
      w.t,
      `insert into teka_v2.daily_assignment (release_id, calendar_profile_version_id, academic_year_id, year_start, year_end, grade_code, assignment_date, slot, lesson_version_id)
       values ($1, $2, '2026-2027', $3, $4, 'PS', $5, 2, $6)`,
      [RELEASE, cpv, y.s, y.e, DAY, lv],
    );
    await fx(w.t, "select teka_v2.publish_release($1)", [RELEASE]);
    await fx(w.t, "insert into teka_v2.runtime_toggle (id, staff_draft_read) values (1, true) on conflict (id) do update set staff_draft_read = true");
    await fx(w.t, "update teka_v2_pilot.runtime_toggle set staff_editorial = true where id = 1");
    return { hasPilot, cpv };
  });
  const needsPilot = (ctx: TestContext) => ctx.skip(!box.s.hasPilot, "teka_v2_pilot (migration 0025) absent from this database");

  /** Shared state across the ordered cases below (one world, one lifecycle). */
  const st: { reference?: Record<string, unknown>; v1?: { id: string; sha: string }; v2?: { id: string; sha: string } } = {};
  const draft = (over: Record<string, unknown> = {}) => ({
    lessonKey: "pilot.ps.les-mots-du-jardin",
    expectedVersionNo: 1,
    gradeCode: "PS",
    calendar: { profileId: PROFILE, versionNo: 1 },
    assignmentDate: DAY,
    slot: 1,
    content: st.reference,
    ...over,
  });
  const fields = async (r: Response) => ((await json<{ errors?: { field: string; code: string }[] }>(r)).errors ?? []).map((e) => e.code);
  const editionCount = async () => (await fx<{ n: number }>(box.w.t, "select count(*)::int as n from teka_v2_pilot.lesson_edition"))[0]!.n;
  const eventCount = async () => (await fx<{ n: number }>(box.w.t, "select count(*)::int as n from teka_v2_pilot.edition_event"))[0]!.n;

  describe("gate and authority", () => {
    it("V2 gate off or production: generic 404 before any identity (no cookie work)", async (ctx) => {
      needsPilot(ctx);
      const w = box.w;
      for (const arrange of [() => delete process.env.TEKA_V2_FOUNDATION, () => (process.env.TEKA_ENV = "production")]) {
        arrange();
        try {
          const r = await pe.get(w.owner, "/");
          expect(r.status).toBe(404);
          expect(r.headers.get("set-cookie")).toBeNull();
          expect(r.headers.get("cache-control")).toBe("no-store, max-age=0");
          expect((await pe.post(w.owner, "/editions", draft())).status).toBe(404);
          expect(pilotRoute.OPTIONS().status).toBe(404);
        } finally {
          process.env.TEKA_V2_FOUNDATION = "fixture";
          process.env.TEKA_ENV = "test";
        }
      }
      expect(pilotRoute.OPTIONS().status).toBe(405);
    });

    it("role matrix from SQL: anonymous 401, password-only staff 401, parent and Superadmin 403, MFA editorial staff 200", async (ctx) => {
      needsPilot(ctx);
      const w = box.w;
      expect(await code(await pe.get(null, "/"))).toEqual([401, "unauthenticated"]);
      expect(await code(await pe.get(w.parentA, "/"))).toEqual([403, "forbidden"]);
      expect(await code(await pe.get(w.superadmin, "/"))).toEqual([403, "forbidden"]);
      const ped = await pe.get(w.ped, "/");
      expect(ped.status).toBe(200);
      expect(await json(ped)).toMatchObject({ editorial: "v2_pilot_editorial", mode: "fixture", roles: ["pedagogical_admin"], mediaEligibility: "isolated_evaluation_only" });
      expect((await json<{ roles: string[] }>(await pe.get(w.owner, "/"))).roles).toEqual(["editorial_owner"]);
      expect((await json<{ roles: string[] }>(await pe.get(w.both, "/"))).roles).toEqual(["editorial_owner", "pedagogical_admin"]);
      // The password step alone (an MFA challenge cookie, no MFA staff session) never reaches the pilot. Last: it
      // signs the Superadmin in again, whatever that does to its existing session.
      const half = await passwordStep(w.h, w.superadmin.email);
      expect(half.status).toBe("mfa_required");
      const r = await pe.get({ cookie: half.mfa }, "/");
      expect(r.status).toBe(401);
      expect(await code(await pe.post({ cookie: half.mfa }, "/validate", draft()))).toEqual([401, "unauthenticated"]);
    });

    it("pilot toggle off: 404 for the editorial staff, and staff_roles() is empty", async (ctx) => {
      needsPilot(ctx);
      const w = box.w;
      await fx(w.t, "update teka_v2_pilot.runtime_toggle set staff_editorial = false where id = 1");
      try {
        expect(await code(await pe.get(w.owner, "/"))).toEqual([404, "not_found"]);
        const page = await editorialPageAccess(new Headers({ cookie: w.owner.cookie }), ({ tx, scope }) => pilotPageState(tx, scope));
        expect(page.kind === "ok" ? page.data : page.kind).toEqual({ state: "off" });
      } finally {
        await fx(w.t, "update teka_v2_pilot.runtime_toggle set staff_editorial = true where id = 1");
      }
      const page = await editorialPageAccess(new Headers({ cookie: w.ped.cookie }), ({ tx, scope }) => pilotPageState(tx, scope));
      expect(page.kind === "ok" ? page.data : page.kind).toEqual({ state: "ok", roles: ["pedagogical_admin"] });
    });

    it("mutations need the exact Origin, JSON and the prepared actor; nothing is written otherwise", async (ctx) => {
      needsPilot(ctx);
      const w = box.w;
      const before = await editionCount();
      expect(await code(await pe.post(w.ped, "/validate", draft(), { origin: "https://evil.example" }))).toEqual([403, "origin_mismatch"]);
      expect(await code(await pe.post(w.ped, "/validate", draft(), { origin: "null" }))).toEqual([403, "origin_required"]);
      expect(await code(await pe.post(w.ped, "/validate", draft(), { "sec-fetch-site": "cross-site" }))).toEqual([403, "origin_mismatch"]);
      expect(await code(await pe.post(w.ped, "/validate", draft(), { "content-type": "text/plain" }))).toEqual([415, "unsupported_media_type"]);
      // st.reference is not imported yet here: an explicit (syntactically present) content object keeps the body
      // past the shape check so the refusal comes from the actor binding, not a 422 on a missing field.
      expect(await code(await pe.post(w.ped, "/editions", draft({ content: {} }), { "X-Teka-Editorial-Actor": w.owner.userId }))).toEqual([409, "editorial_actor_mismatch"]);
      expect(await editionCount()).toBe(before);
    });
  });

  describe("authoring, publication, correction, withdrawal", () => {
    it("reference import pins every media ref on the fixture manifest (nothing written)", async (ctx) => {
      needsPilot(ctx);
      const r = await pe.get(box.w.ped, "/reference/PS");
      expect(r.status).toBe(200);
      const b = await json<{ content: Record<string, unknown>; pinning: { unpinned: string[]; pinned: number; index: string }; suggested: { assignmentDate: string } }>(r);
      expect(b.pinning).toMatchObject({ unpinned: [], index: "available" });
      expect(b.pinning.pinned).toBeGreaterThan(10);
      expect(b.suggested.assignmentDate).toBe(DAY);
      st.reference = b.content;
      expect(await editionCount()).toBe(0);
    });

    it("validation: a valid draft passes every check; media are labelled private-evaluation, never approved", async (ctx) => {
      needsPilot(ctx);
      const r = await pe.post(box.w.ped, "/validate", draft());
      expect(r.status).toBe(200);
      expect(await json(r)).toEqual({
        ok: true,
        issues: [],
        nextVersionNo: 1,
        badges: {
          contract: "valid",
          objectives: "found",
          calendar: "eligible",
          route: "free",
          media: "available_private_evaluation",
          mediaEligibility: "isolated_evaluation_only",
          humanMediaApproval: "none",
        },
      });
    });

    it("refuses invalid drafts before any write (grade + date + slot, objectives, media receipts, strict body)", async (ctx) => {
      needsPilot(ctx);
      const w = box.w;
      const before = await editionCount();
      expect((await fields(await pe.post(w.ped, "/editions", draft({ assignmentDate: "2026-09-05" })))).some((c) => c.startsWith("not_a_learning_day:"))).toBe(true); // Saturday
      expect(await fields(await pe.post(w.ped, "/editions", draft({ assignmentDate: "2027-01-04" })))).toContain("not_a_learning_day:statutory_holiday"); // a Monday holiday (no month window since 0027)
      expect(await fields(await pe.post(w.ped, "/editions", draft({ slot: 2 })))).toContain("phase02_assignment_occupies_route");
      expect(await fields(await pe.post(w.ped, "/editions", draft({ gradeCode: "MS" })))).toContain("objective_unknown_for_grade:LAN.VOC.PS.01");
      const broken = structuredClone(st.reference) as { activities: { introAudio: { sha256: string } }[] };
      broken.activities[0]!.introAudio.sha256 = "0".repeat(64);
      const media = await fields(await pe.post(w.ped, "/editions", draft({ content: broken })));
      expect(media.some((c) => c.startsWith("digest_mismatch:ecoute-pomme:intro_audio:"))).toBe(true);
      expect((await pe.post(w.ped, "/editions", draft({ content: { schema: "teka-v2-pilot/1" } }))).status).toBe(422);
      expect(await code(await pe.post(w.ped, "/editions", { ...draft(), contentOrigin: "canonical" }))).toEqual([422, "unknown_field"]);
      expect(await editionCount()).toBe(before);
    });

    it("creates version 1 as a pedagogical admin; SQL binds the digest; a stale version is 409", async (ctx) => {
      needsPilot(ctx);
      const w = box.w;
      const r = await pe.post(w.ped, "/editions", draft());
      expect(r.status).toBe(201);
      const b = await json<{ editionId: string; contentSha256: string; versionNo: number; status: string }>(r);
      expect(b).toMatchObject({ versionNo: 1, status: "draft" });
      const row = (
        await fx<{ ok: boolean; origin: string; by: string }>(
          w.t,
          "select content_sha256 = public.teka_jsonb_sha256(content) and content_sha256 = $2 as ok, content_origin as origin, created_by_user_id::text as by from teka_v2_pilot.lesson_edition where id = $1",
          [b.editionId, b.contentSha256],
        )
      )[0]!;
      expect(row).toEqual({ ok: true, origin: "fictional_fixture", by: w.ped.userId });
      st.v1 = { id: b.editionId, sha: b.contentSha256 };
      const again = await pe.post(w.ped, "/editions", draft());
      expect(await code(again)).toEqual([409, "version_conflict"]);
      expect((await json<{ currentVersion: number }>(again)).currentVersion).toBe(1);
      expect(await eventCount()).toBe(0);
    });

    it("publication: owner only, digest-bound, explicit review, private scope only", async (ctx) => {
      needsPilot(ctx);
      const w = box.w;
      const v1 = st.v1!;
      const pub = (over: Record<string, unknown> = {}) => ({
        decision: "publish",
        reviewedSha256: v1.sha,
        expectedVisibleEditionId: null,
        resumePolicy: null,
        scope: "fixture_private_evaluation",
        review: { contentReviewed: true, mediaNotHumanApproved: true, notForProduction: true },
        ownerWords: "[FICTIF] Relu pour l’évaluation privée du pilote.",
        ...over,
      });
      const path = `/editions/${v1.id}/publication`;
      expect(await code(await pe.post(w.ped, path, pub()))).toEqual([403, "forbidden"]);
      expect(await code(await pe.post(w.owner, path, pub({ reviewedSha256: "a".repeat(64) })))).toEqual([409, "version_conflict"]);
      expect(await code(await pe.post(w.owner, path, pub({ scope: "production" })))).toEqual([422, "validation_failed"]);
      expect(await code(await pe.post(w.owner, path, { ...pub(), public: true }))).toEqual([422, "unknown_field"]);
      expect(await code(await pe.post(w.owner, path, pub({ review: { contentReviewed: true, mediaNotHumanApproved: false, notForProduction: true } })))).toEqual([422, "validation_failed"]);
      expect(await code(await pe.post(w.owner, path, pub({ ownerWords: "" })))).toEqual([422, "validation_failed"]);
      expect(await code(await pe.post(w.owner, path, pub({ resumePolicy: "closed" })))).toEqual([422, "validation_failed"]);
      expect(await eventCount()).toBe(0);
      // 07-C: a publication is a sensitive action; without a fresh password_totp proof of THIS session, SQL refuses it.
      expect(await code(await pe.post(w.owner, path, pub()))).toEqual([403, "step_up_required"]);
      expect(await eventCount()).toBe(0);
      await stepUp(w, w.owner);
      const ok = await pe.post(w.owner, path, pub());
      expect(ok.status).toBe(201);
      const audit = await fx<{ action: string; outcome: string; target_id: string; metadata: Record<string, unknown> }>(
        w.t,
        "select action, outcome, target_id, metadata from audit_event where actor_user_id = $1 and action like 'pilot.edition.%' order by id",
        [w.owner.userId],
      );
      expect(audit.map((a) => [a.action, a.outcome, a.target_id, a.metadata.role, a.metadata.contentSha256, a.metadata.supersededEditionId])).toEqual([
        ["pilot.edition.published", "success", v1.id, "editorial_owner", v1.sha, null],
      ]);
      expect(typeof audit[0]!.metadata.stepUpId).toBe("string");
      expect((await fx<{ c: string | null }>(w.t, "select consumed_at::text as c from auth_step_up where id = $1", [audit[0]!.metadata.stepUpId]))[0]!.c).not.toBeNull();
      expect(await json(ok)).toMatchObject({ status: "published", scope: "fixture_private_evaluation", mediaEligibility: "isolated_evaluation_only", supersededEditionId: null });
      const ev = await fx<{ kind: string; actor_role: string; reason: string; sha: string }>(
        w.t,
        "select kind, actor_role, reason, content_sha256 as sha from teka_v2_pilot.edition_event where edition_id = $1",
        [v1.id],
      );
      expect(ev).toEqual([{ kind: "published", actor_role: "editorial_owner", sha: v1.sha, reason: publicationReason(v1.sha, "[FICTIF] Relu pour l’évaluation privée du pilote.") }]);
      expect(await fx(w.t, "select edition_id::text as id from teka_v2_pilot.visible_edition")).toEqual([{ id: v1.id }]);
      expect(await code(await pe.post(w.owner, path, pub()))).toEqual([409, "editorial_state_conflict"]);
    });

    it("correction: a new immutable version on the same route supersedes v1 only with the expected pointer", async (ctx) => {
      needsPilot(ctx);
      const w = box.w;
      const v1 = st.v1!;
      const corrected = { ...(st.reference as Record<string, unknown>), titleFr: "Les mots du jardin (corrigé)" };
      // The route of a lesson key never changes (SQL guard).
      expect(await fields(await pe.post(w.ped, "/editions", draft({ expectedVersionNo: 2, slot: 3, content: corrected })))).toContain("route_changed");
      const r = await pe.post(w.ped, "/editions", draft({ expectedVersionNo: 2, content: corrected }));
      expect(r.status).toBe(201);
      const b = await json<{ editionId: string; contentSha256: string; versionNo: number }>(r);
      expect(b.versionNo).toBe(2);
      expect(b.contentSha256).not.toBe(v1.sha);
      st.v2 = { id: b.editionId, sha: b.contentSha256 };
      const view = await json<{ routeVisibleEditionId: string; nextVersionNo: number; edition: { status: string } }>(await pe.get(w.owner, `/editions/${b.editionId}`));
      expect(view).toMatchObject({ routeVisibleEditionId: v1.id, nextVersionNo: 3, edition: { status: "draft" } });
      const pub = (expected: string | null, resumePolicy: string | null) => ({
        decision: "publish",
        reviewedSha256: b.contentSha256,
        expectedVisibleEditionId: expected,
        resumePolicy,
        scope: "fixture_private_evaluation",
        review: { contentReviewed: true, mediaNotHumanApproved: true, notForProduction: true },
        ownerWords: "[FICTIF] Correction relue.",
      });
      expect(await code(await pe.post(w.owner, `/editions/${b.editionId}/publication`, pub(null, null)))).toEqual([409, "version_conflict"]);
      expect(await code(await pe.post(w.owner, `/editions/${b.editionId}/publication`, pub(v1.id, null)))).toEqual([422, "validation_failed"]);
      expect(await code(await pe.post(w.owner, `/editions/${b.editionId}/publication`, pub(v1.id, "resume_allowed")))).toEqual([403, "step_up_required"]);
      await stepUp(w, w.owner);
      expect((await pe.post(w.owner, `/editions/${b.editionId}/publication`, pub(v1.id, "resume_allowed"))).status).toBe(201);
      expect((await fx<{ action: string }>(w.t, "select action from audit_event where target_id = $1 and action like 'pilot.edition.%'", [b.editionId])).map((r) => r.action)).toEqual([
        "pilot.edition.correction_published",
      ]);
      expect(await fx(w.t, "select edition_id::text as id from teka_v2_pilot.visible_edition")).toEqual([{ id: b.editionId }]);
      expect(await fx(w.t, "select kind, resume_policy from teka_v2_pilot.edition_event where edition_id = $1 order by seq", [v1.id])).toEqual([
        { kind: "published", resume_policy: null },
        { kind: "superseded", resume_policy: "resume_allowed" },
      ]);
    });

    it("withdrawal: only the visible edition, with a reason and a resume policy; either role", async (ctx) => {
      needsPilot(ctx);
      const w = box.w;
      const { v1, v2 } = st as Required<typeof st>;
      expect(await code(await pe.post(w.ped, `/editions/${v1.id}/withdrawal`, { reviewedSha256: v1.sha, resumePolicy: "closed", reason: "[FICTIF] Retrait de test." }))).toEqual([
        409,
        "lesson_not_published",
      ]);
      expect(await code(await pe.post(w.ped, `/editions/${v2.id}/withdrawal`, { reviewedSha256: v2.sha, resumePolicy: "closed", reason: "" }))).toEqual([422, "validation_failed"]);
      expect(await code(await pe.post(w.ped, `/editions/${v2.id}/withdrawal`, { reviewedSha256: v2.sha, reason: "[FICTIF] Retrait de test." }))).toEqual([422, "validation_failed"]);
      const wd = { reviewedSha256: v2.sha, resumePolicy: "closed", reason: "[FICTIF] Retrait de test." };
      expect(await code(await pe.post(w.ped, `/editions/${v2.id}/withdrawal`, wd))).toEqual([403, "step_up_required"]);
      await stepUp(w, w.ped);
      const r = await pe.post(w.ped, `/editions/${v2.id}/withdrawal`, wd);
      expect(r.status).toBe(200);
      expect(await fx(w.t, "select action, outcome, reason from audit_event where target_id = $1 and action = 'pilot.edition.withdrawn'", [v2.id])).toEqual([
        { action: "pilot.edition.withdrawn", outcome: "success", reason: "[FICTIF] Retrait de test." },
      ]);
      expect(await json(r)).toMatchObject({ status: "withdrawn", resumePolicy: "closed", actorRole: "pedagogical_admin" });
      expect(await fx(w.t, "select count(*)::int as n from teka_v2_pilot.visible_edition")).toEqual([{ n: 0 }]);
      expect(await code(await pe.post(w.owner, `/editions/${v2.id}/withdrawal`, { reviewedSha256: v2.sha, resumePolicy: "closed", reason: "[FICTIF] Encore." }))).toEqual([409, "lesson_not_published"]);
      const list = await json<{ editions: { id: string; status: string; visible: boolean }[] }>(await pe.get(w.owner, "/"));
      expect(list.editions.map((e) => [e.id, e.status, e.visible])).toEqual(
        expect.arrayContaining([
          [v1.id, "superseded", false],
          [v2.id, "withdrawn", false],
        ]),
      );
    });

    it("list filters (review R-03/R-04): month, grade, exact route and exact key lookups; invalid parameters are 400", async (ctx) => {
      needsPilot(ctx);
      const w = box.w;
      type List = { filters: Record<string, string | null>; editions: { lessonKey: string; gradeCode: string; assignmentDate: string; versionNo: number }[]; editionsTruncated: boolean; editionLimit: number };
      const all = await json<List>(await pe.get(w.owner, ""));
      expect(all.filters).toEqual({ month: null, grade: null, date: null, lessonKey: null });
      expect(all.editionsTruncated).toBe(false);
      expect(all.editions.length).toBeGreaterThan(0);
      const key = "pilot.ps.les-mots-du-jardin";
      const byKey = await json<List>(await pe.get(w.owner, `?lessonKey=${key}`));
      expect(byKey.filters).toEqual({ month: null, grade: null, date: null, lessonKey: key });
      expect(byKey.editions.length).toBeGreaterThan(0);
      expect(byKey.editions.every((e) => e.lessonKey === key)).toBe(true);
      expect(byKey.editions.length).toBe(all.editions.filter((e) => e.lessonKey === key).length);
      const route = await json<List>(await pe.get(w.owner, `?date=${DAY}&grade=PS`));
      expect(route.editions.length).toBe(all.editions.filter((e) => e.assignmentDate === DAY && e.gradeCode === "PS").length);
      expect(route.editions.every((e) => e.assignmentDate === DAY && e.gradeCode === "PS")).toBe(true);
      expect((await json<List>(await pe.get(w.owner, `?date=${DAY}&grade=GS`))).editions).toEqual([]);
      expect((await json<List>(await pe.get(w.owner, "?lessonKey=pilot.nobody.uses-this"))).editions).toEqual([]);
      const sept = await json<List>(await pe.get(w.owner, "?month=2026-09&grade=PS"));
      expect(sept.filters).toEqual({ month: "2026-09", grade: "PS", date: null, lessonKey: null });
      expect(sept.editions.length).toBe(all.editions.filter((e) => e.assignmentDate.startsWith("2026-09-") && e.gradeCode === "PS").length);
      expect((await json<List>(await pe.get(w.owner, "?month=2026-10"))).editions).toEqual([]);
      // Ascending presentation (date, then version newest first on one key).
      const dates = all.editions.map((e) => e.assignmentDate);
      expect(dates).toEqual([...dates].sort());
      for (const bad of [
        "?month=2026-13",
        "?month=2026-9",
        "?date=2026-02-30&grade=PS",
        "?date=2026-19-39&grade=PS",
        `?date=${DAY}`,
        `?date=${DAY}&month=2026-09&grade=PS`,
        "?grade=XS",
        "?lessonKey=bad%20key",
        `?lessonKey=${key}&grade=PS`,
        "?month=2026-09&month=2026-10",
        "?page=2",
      ]) {
        expect([bad, ...(await code(await pe.get(w.owner, bad)))]).toEqual([bad, 400, "validation_failed"]);
      }
    });

    it("07-B.1 journal and reference views: editorial staff only; parent and Superadmin closed, nothing loaded", async (ctx) => {
      needsPilot(ctx);
      const w = box.w;
      const headers = (who: { cookie: string } | null) => new Headers(who ? { cookie: who.cookie } : {});
      const journal = vi.fn(async ({ tx, actor, scope }: Parameters<Parameters<typeof editorialPageAccess>[1]>[0]) => {
        const gate = await pilotPageState(tx, scope);
        return gate.state === "ok" ? { j: await pilotJournalView(tx, actor, parsePilotJournalFilters({})), ref: await pilotReferenceView(tx) } : null;
      });
      // A parent: closed (the page then renders the refused staff state; the proxy answers 403), the loader never runs.
      expect(await editorialPageAccess(headers(w.parentA), journal)).toEqual({ kind: "closed" });
      // Superadmin holds no editorial role (its session may have been replaced above: closed or sign-in, never ok).
      expect((await editorialPageAccess(headers(w.superadmin), journal)).kind).not.toBe("ok");
      expect(await editorialPageAccess(headers(null), journal)).toEqual({ kind: "redirect", to: "/connexion?etat=connexion-requise" });
      expect(journal).not.toHaveBeenCalled();
      const status = async (p: string, who: { cookie: string } | null) => (await proxy(new NextRequest(`${ORIGIN}${p}`, { headers: headers(who) }))).status;
      for (const p of ["/pedagogie/pilote/journal", "/pedagogie/pilote/tableau"]) {
        expect([p, await status(p, w.parentA)]).toEqual([p, 403]);
        expect([p, [403, 303].includes(await status(p, w.superadmin))]).toEqual([p, true]);
        expect([p, await status(p, null)]).toEqual([p, 303]);
        expect([p, await status(p, w.ped)]).toEqual([p, 200]);
      }
      // The editorial staff (either role) read the journal of the lifecycle above.
      const ped = await editorialPageAccess(headers(w.ped), journal);
      const owner = await editorialPageAccess(headers(w.owner), journal);
      if (ped.kind !== "ok" || owner.kind !== "ok" || !ped.data || !owner.data) throw new Error("editorial staff refused");
      const { j } = owner.data;
      expect(j.counts.published).toBeGreaterThanOrEqual(2);
      expect(j.counts.superseded).toBeGreaterThanOrEqual(1);
      expect(j.counts.withdrawn).toBeGreaterThanOrEqual(1);
      expect(j.entries.length).toBe(j.counts.published + j.counts.superseded + j.counts.withdrawn);
      const times = j.entries.map((e) => e.recordedAt);
      expect(times).toEqual([...times].sort().reverse());
      expect(j.entries.some((e) => e.kind === "published" && e.correction)).toBe(true);
      expect(j.entries.find((e) => e.kind === "withdrawn")).toMatchObject({ actorRole: "pedagogical_admin", byMe: false, resumePolicy: "closed" });
      // « by me » is relative to the reader; no staff user id is ever returned.
      expect(j.entries.filter((e) => e.kind === "published").every((e) => e.byMe && e.actorRole === "editorial_owner")).toBe(true);
      expect(ped.data.j.entries.filter((e) => e.kind === "published").every((e) => !e.byMe)).toBe(true);
      for (const id of [w.owner.userId, w.ped.userId, w.both.userId]) expect(JSON.stringify(owner.data)).not.toContain(id);
      // Filters
      const onlyWithdrawn = await editorialPageAccess(headers(w.owner), ({ tx, actor }) => pilotJournalView(tx, actor, parsePilotJournalFilters({ type: "withdrawn" })));
      expect(onlyWithdrawn.kind === "ok" ? onlyWithdrawn.data.entries.map((e) => e.kind) : onlyWithdrawn.kind).toEqual(Array(j.counts.withdrawn).fill("withdrawn"));
      const gs = await editorialPageAccess(headers(w.owner), ({ tx, actor }) => pilotJournalView(tx, actor, parsePilotJournalFilters({ classe: "GS" })));
      expect(gs.kind === "ok" ? gs.data.entries.every((e) => e.edition.gradeCode === "GS") : gs.kind).toBe(true);
      const cut = await editorialPageAccess(headers(w.owner), ({ tx, actor }) => pilotJournalView(tx, actor, parsePilotJournalFilters({}), 1));
      expect(cut.kind === "ok" ? [cut.data.entries.length, cut.data.truncated] : cut.kind).toEqual([1, true]);
      // Reference data: the three preschool grades, the 2026-2027 year and the published fixture calendar.
      const { ref } = owner.data;
      expect(ref.grades.filter((g) => ["PS", "MS", "GS"].includes(g.code)).map((g) => [g.code, g.active])).toEqual([
        ["PS", true],
        ["MS", true],
        ["GS", true],
      ]);
      expect(ref.academicYears.map((y) => y.id)).toContain("2026-2027");
      expect(ref.calendars).toContainEqual({ profileId: PROFILE, academicYearId: "2026-2027", versionNo: 1, releaseStatus: "published" });
    });

    it("unknown edition and unknown path: 404 for the editorial staff", async (ctx) => {
      needsPilot(ctx);
      expect(await code(await pe.get(box.w.owner, `/editions/${randomUUID()}`))).toEqual([404, "not_found"]);
      expect(await code(await pe.get(box.w.owner, "/nothing-here"))).toEqual([404, "not_found"]);
    });
  });
});

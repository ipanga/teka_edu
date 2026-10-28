/**
 * Phase 3D.2 editorial workflow through the REAL route handler (/api/v1/editorial/[[...path]]) on
 * real PostgreSQL 17 as teka_app (PREPARED for Root's D2 SQL gate: migrations 0017-0019 must be
 * applied by the harness's normal migrator run, which Root authorises first).
 *
 * Fictional only: the synthetic [FICTIF] month of tests/fixtures/editorial/package.ts, decided by a
 * 'fixture_authorization'; no test records an owner acceptance. Covered (owner §13):
 * - disabled by default: the Phase 3B reserved answers, nothing written;
 * - roles server-side: anonymous, parent, household owner, Superadmin, pedagogical admin vs owner;
 * - the whole lifecycle of September 2026 (22 PS + 22 GS from the projection), the four gates
 *   (technical computed, three attributed declarations), findings, the presentation-bound decision
 *   with a fresh MFA step-up, local publication in the same transaction, month gating;
 * - stale hashes / presentations, idempotency (same key + body replay, other body 409);
 * - pinned sessions across withdrawal, restore and supersession; parents see lessons only after
 *   publication; two unrelated households; illustration reads; hidden acceptance + owner
 *   visibility change; immutability;
 * - R86 (0019): safety withdrawal of an EXPLICIT lesson list and of the whole revision, explicit
 *   and whole restores, and their refusals (malformed scope, wrong role, stale proof / manifest);
 * - D2-EDITORIAL-IMPOSSIBLE-CALENDAR-DATE: impossible days are 422 (404 in a path), never 500.
 *
 * Lifecycle (Root's 08 diagnosis, test harness only): the September narrative shares ONE world;
 * every other block arranges its OWN fresh disposable world explicitly (helpers/editorial.ts
 * isolatedWorld), so a failure cannot cascade across blocks. The TOTP test clock is monotonic.
 */
import { randomUUID } from "node:crypto";
import pg from "pg";
import { afterEach, describe, expect, it, vi } from "vitest";
import { api, type Adult } from "./helpers/learning";
import {
  acceptedMonth,
  age,
  assetBody,
  ASSET,
  closeTrackedClients,
  code,
  decide,
  ed,
  fx,
  importMonth,
  isolatedWorld,
  json,
  makeReady,
  monthLessons,
  OWNER_WORDS,
  present,
  stepUp,
  unchangedEditorial,
  configureApp,
  type EdWorld,
  type Revision,
} from "./helpers/editorial";
import { setLearningClock } from "../fixtures/learning/seed";

let w: EdWorld;
let sept: Revision;

afterEach(async () => {
  await closeTrackedClients();
  vi.useRealTimers();
});

const asAdult = (s: { cookie: string }) => s as unknown as Adult;
const START_PS_0903 = { plannedLesson: { level: "PS", date: "2026-09-03" }, actualDate: "2026-09-03" };
/** The lesson a family would start now (null = none), ground truth of the 0012/0018 helper. */
const current = async (level: "PS" | "GS", date: string) =>
  (await fx<{ id: string | null }>(w.t, "select public.teka_current_lesson('2026-2027', $1, $2::date)::text as id", [level, date]))[0]!.id;

describe("one fictional world: the default-disabled answers, server-side roles, the September 2026 lifecycle and integrity", () => {
  isolatedWorld("editorial", (world) => {
    w = world;
    return Promise.resolve(true);
  });

  describe("disabled by default (canonical configuration): the Phase 3B reserved answers, nothing written", () => {
    it("anonymous 401, parent 403 forbidden, MFA staff 403 staff_functions_unavailable on every method", async () => {
      configureApp(w.t, "disabled");
      try {
        await unchangedEditorial(w.t, async () => {
          expect(await code(await ed.get(null, "/packages"))).toEqual([401, "unauthenticated"]);
          expect(await code(await ed.get(w.parentA, "/packages"))).toEqual([403, "forbidden"]);
          expect(await code(await ed.get(w.ped, "/packages"))).toEqual([403, "staff_functions_unavailable"]);
          expect(await code(await ed.post(w.ped, "/packages", { month: "2026-09", levels: ["PS", "GS"] }))).toEqual([403, "staff_functions_unavailable"]);
          expect(await code(await ed.get(w.superadmin, "/packages"))).toEqual([403, "forbidden"]);
        });
      } finally {
        configureApp(w.t, "fixture");
      }
    });
  });

  describe("roles are enforced server-side (fixture mode)", () => {
    it("anonymous 401; parent, household owner and Superadmin 403; nothing written", async () => {
      await unchangedEditorial(w.t, async () => {
        expect(await code(await ed.get(null, "/me"))).toEqual([401, "unauthenticated"]);
        for (const who of [w.parentA, w.parentB, w.superadmin]) {
          expect(await code(await ed.get(who, "/me"))).toEqual([403, "forbidden"]);
          expect(await code(await ed.post(who, "/packages", { month: "2026-09", levels: ["PS", "GS"] }))).toEqual([403, "forbidden"]);
        }
      });
    });

    it("the editorial owner cannot create a month or import; the pedagogical admin cannot present", async () => {
      await unchangedEditorial(w.t, async () => {
        expect(await code(await ed.post(w.owner, "/packages", { month: "2026-09", levels: ["PS", "GS"] }))).toEqual([403, "forbidden"]);
        expect(await code(await ed.post(w.owner, "/packages/TK-PKG-2026-09-FICTIF/revisions", { expectedLatestRevisionNo: 0, lessons: await monthLessons(w.t, "2026-09"), assets: [] }))).toEqual([
          403,
          "forbidden",
        ]);
      });
      const me = await json<{ roles: string[] }>(await ed.get(w.both, "/me"));
      expect(me.roles).toEqual(["editorial_owner", "pedagogical_admin"]);
    });

    it("the editorial role gives no household access: the owner's child routes answer 404", async () => {
      expect((await api.today(asAdult(w.owner), w.psA)).status).toBe(404);
      expect((await api.today(asAdult(w.ped), w.psB)).status).toBe(404);
    });

    it("mutations keep the same-origin JSON guard and the Idempotency-Key requirement", async () => {
      expect(await code(await ed.post(w.ped, "/packages", { month: "2026-09", levels: ["PS", "GS"] }, null))).toEqual([400, "idempotency_key_required"]);
      expect(await code(await ed.post(w.ped, "/packages", { month: "2026-09", levels: ["PS", "GS"], extra: 1 }))).toEqual([422, "unknown_field"]);
    });
  });

  describe("the fictional September 2026 lifecycle", () => {
    it("creates the FIRST month only; the next month waits for its acceptance", async () => {
      const r = await ed.post(w.ped, "/packages", { month: "2026-09", levels: ["PS", "GS"] });
      expect(r.status).toBe(201);
      expect(await json(r)).toMatchObject({ packageId: "TK-PKG-2026-09-FICTIF", contentOrigin: "fictional_fixture", academicYear: "2026-2027" });
      expect(await code(await ed.post(w.ped, "/packages", { month: "2026-10", levels: ["PS", "GS"] }))).toEqual([409, "month_not_started"]);
      expect(await code(await ed.post(w.ped, "/packages", { month: "2026-09", levels: ["PS"] }))).toEqual([409, "package_exists"]);
    });

    it("imports a full month: 22 PS + 22 GS from the sealed projection, the technical gate COMPUTED by SQL", async () => {
      sept = await importMonth(w, "2026-09", { illustrate: true, create: false });
      const v = await json<{ state: string; latest: boolean; lessons: unknown[]; gates: { gate: string; outcome: string; method: string; report: Record<string, unknown> }[]; assets: { altFr: string }[] }>(
        await ed.get(w.ped, `/revisions/${sept.revisionId}`),
      );
      expect([v.state, v.latest, v.lessons.length]).toEqual(["draft", true, 44]);
      expect(v.gates).toHaveLength(1);
      expect(v.gates[0]).toMatchObject({ gate: "technical", outcome: "pass", method: "computed" });
      expect(v.gates[0]!.report).toMatchObject({ expectedPerLevel: { PS: 22, GS: 22 }, presentPerLevel: { PS: 22, GS: 22 }, missing: [], lessonIssues: [], assetIssues: [], pass: true });
      expect(v.assets[0]!.altFr.startsWith("[FICTIF] ")).toBe(true);
      // Before any decision: nothing is available to families.
      expect((await fx(w.t, "select count(*)::int as n from published_lesson"))[0]).toEqual({ n: 0 });
      expect((await api.start(w.parentA, w.psA, { plannedLesson: { level: "PS", date: "2026-09-03" }, actualDate: "2026-09-03" })).status).toBe(409);
    });

    it("no client can declare the technical gate: it is computed by SQL only", async () => {
      expect(await code(await ed.post(w.ped, `/revisions/${sept.revisionId}/gates`, { manifestSha256: sept.sha, gate: "technical", outcome: "pass", evidenceSha256: "1".repeat(64), evidenceReference: "x", declaration: "[FICTIF] x" }))).toEqual([
        422,
        "validation_failed",
      ]);
    });

    it("review: gates are required, a blocking finding blocks, its resolution unblocks", async () => {
      const t = (action: string) => ed.post(w.ped, `/revisions/${sept.revisionId}/transitions`, { manifestSha256: sept.sha, action });
      expect((await t("submit_for_review")).status).toBe(200);
      expect(await code(await t("mark_ready_for_owner"))).toEqual([409, "gates_not_passed"]);
      for (const gate of ["pedagogical", "linguistic", "media"]) {
        const g = await ed.post(w.ped, `/revisions/${sept.revisionId}/gates`, {
          manifestSha256: sept.sha,
          gate,
          outcome: "pass",
          evidenceSha256: "0".repeat(63) + "1",
          evidenceReference: "[FICTIF] Rapport de test",
          declaration: `[FICTIF] Déclaration de test (${gate}) ; aucune validation réelle.`,
        });
        expect(g.status).toBe(201);
      }
      // A declaration on fictional content must be labelled [FICTIF].
      expect(await code(await ed.post(w.ped, `/revisions/${sept.revisionId}/gates`, { manifestSha256: sept.sha, gate: "media", outcome: "pass", evidenceSha256: "2".repeat(64), evidenceReference: "x", declaration: "sans mention" }))).toEqual([
        422,
        "fixture_label_required",
      ]);
      const f = await ed.post(w.owner, `/revisions/${sept.revisionId}/findings`, { manifestSha256: sept.sha, severity: "blocking", category: "safety", level: "PS", date: "2026-09-03", activityIndex: 1, body: "[FICTIF] Remarque bloquante de test" });
      expect(f.status).toBe(201);
      expect(await code(await t("mark_ready_for_owner"))).toEqual([409, "open_blocking_findings"]);
      const fid = (await json<{ findingId: string }>(f)).findingId;
      expect((await ed.post(w.ped, `/findings/${fid}/resolution`, { resolution: "wont_fix", note: "[FICTIF] Sans objet pour la fixture", resolvedInPackageRevisionId: null })).status).toBe(200);
      expect(await code(await ed.post(w.ped, `/findings/${fid}/resolution`, { resolution: "resolved", note: "x", resolvedInPackageRevisionId: null }))).toEqual([409, "finding_already_resolved"]);
      expect((await t("mark_ready_for_owner")).status).toBe(200);
    });

    it("the decision needs the owner's own presentation, the exact manifest and a FRESH step-up; refusals write nothing", async () => {
      expect(await code(await ed.post(w.ped, `/revisions/${sept.revisionId}/presentations`, { manifestSha256: sept.sha }))).toEqual([403, "forbidden"]);
      const pid = await present(w, sept);
      const body = { manifestSha256: sept.sha, decision: "accepted", acceptedScope: null, visibility: "family_app", ownerWords: OWNER_WORDS };
      await unchangedEditorial(w.t, async () => {
        expect(await code(await ed.post(w.owner, `/presentations/${pid}/decision`, body))).toEqual([403, "step_up_required"]);
        expect(await code(await ed.post(w.ped, `/presentations/${pid}/decision`, body))).toEqual([403, "forbidden"]);
        expect(await code(await ed.post(w.both, `/presentations/${pid}/decision`, body))).toEqual([403, "step_up_required"]);
      });
      await stepUp(w, w.owner);
      await unchangedEditorial(w.t, async () => {
        expect(await code(await ed.post(w.owner, `/presentations/${pid}/decision`, { ...body, manifestSha256: "f".repeat(64) }))).toEqual([409, "manifest_mismatch"]);
        expect(await code(await ed.post(w.owner, `/presentations/${pid}/decision`, { ...body, ownerWords: "J’accepte (sans mention)" }))).toEqual([422, "fixture_label_required"]);
      });
      // Another owner session cannot use this presentation (bound to the session that saw it).
      const key = randomUUID();
      const r = await ed.post(w.owner, `/presentations/${pid}/decision`, body, key);
      expect(r.status).toBe(201);
      const d = await json<{ ownerDecisionId: string; decisionKind: string; publishedLessons: number }>(r);
      expect([d.decisionKind, d.publishedLessons]).toEqual(["fixture_authorization", 44]);
      // Same key + same body: the stored answer, nothing new - re-authorised by SQL after the
      // idempotency wait, WITHOUT a new step-up (the proof was consumed by the decision) and
      // consuming / writing nothing. Same key + other body: 409.
      await unchangedEditorial(w.t, async () => {
        const replay = await ed.post(w.owner, `/presentations/${pid}/decision`, body, key);
        expect([replay.status, replay.headers.get("idempotent-replay"), await json(replay)]).toEqual([201, "true", d]);
        expect(await code(await ed.post(w.owner, `/presentations/${pid}/decision`, { ...body, visibility: "hidden" }, key))).toEqual([409, "idempotency_key_reused"]);
      });
      // The replay is answered only to a CURRENT editorial owner: the pedagogical admin's request
      // under the same key is a different scope (other actor) and is refused by the capability.
      expect(await code(await ed.post(w.ped, `/presentations/${pid}/decision`, body, key))).toEqual([403, "forbidden"]);
      // Ground truth: the decision, its attestation, the consumed proof, the publication.
      const [row] = await fx(w.t, "select decision_kind, owner_words, recorded_by_label, bound_manifest_sha256, visibility_scope from owner_decision where id = $1", [d.ownerDecisionId]);
      expect(row).toEqual({ decision_kind: "fixture_authorization", owner_words: OWNER_WORDS, recorded_by_label: "fixture:editorial_owner", bound_manifest_sha256: sept.sha, visibility_scope: "family_app" });
      const [att] = await fx<{ actor_user_id: string; session_id: string; consumed: boolean }>(
        w.t,
        "select a.actor_user_id::text, a.session_id::text, (select s.consumed_at is not null from auth_step_up s where s.id = a.step_up_id) as consumed from owner_decision_attestation a where a.owner_decision_id = $1",
        [d.ownerDecisionId],
      );
      expect(att).toEqual({ actor_user_id: w.owner.userId, session_id: w.owner.sessionId, consumed: true });
      expect((await fx(w.t, "select count(*)::int as n from published_lesson where package_revision_id = $1", [sept.revisionId]))[0]).toEqual({ n: 44 });
      expect((await fx(w.t, "select array_agg(to_state order by id) as s from editorial_workflow_event where package_revision_id = $1", [sept.revisionId]))[0]).toEqual({
        s: ["draft", "in_review", "ready_for_owner", "owner_accepted", "published_local"],
      });
      expect((await fx(w.t, "select count(*)::int as n from owner_decision where decision_kind = 'owner_acceptance'"))[0]).toEqual({ n: 0 });
    });

    it("publication makes the accepted lessons startable for families; the next month may now begin", async () => {
      const s = await api.start(w.parentA, w.psA, { plannedLesson: { level: "PS", date: "2026-09-03" }, actualDate: "2026-09-03" });
      expect(s.status).toBe(201);
      expect((await ed.post(w.ped, "/packages", { month: "2026-10", levels: ["PS", "GS"] })).status).toBe(201);
    });

    it("illustrations: published or pinned references only; a known hash alone is never enough; two households isolated", async () => {
      const ok = await ed.illustration(w.parentA, w.psA, ASSET.mediaSha256);
      expect([ok.status, ok.headers.get("content-type"), ok.headers.get("x-content-type-options"), ok.headers.get("cache-control")]).toEqual([200, "image/webp", "nosniff", "no-store, max-age=0"]);
      expect(Buffer.from(await ok.arrayBuffer()).equals(ASSET.bytes)).toBe(true);
      expect((await ed.illustration(w.parentB, w.psA, ASSET.mediaSha256)).status).toBe(404);
      expect((await ed.illustration(w.parentA, w.psA, "b".repeat(64))).status).toBe(404);
      const preview = await ed.get(w.ped, `/media/${ASSET.mediaSha256}`);
      expect([preview.status, preview.headers.get("x-content-type-options")]).toEqual([200, "nosniff"]);
      expect((await ed.get(w.parentA, `/media/${ASSET.mediaSha256}`)).status).toBe(403);
    });
  });

  describe("integrity", () => {
    it("negative control: an owner acceptance cannot be written in a disposable database (refused, nothing persisted)", async () => {
      // Bound to ONE actual fictional revision (September's, proved to match first); the 0012 guard
      // must refuse the insert itself (42501). The transaction is ALWAYS rolled back, so even an
      // unexpected success could never persist an acceptance.
      const decisions = () => fx(w.t, "select count(*)::int as n, md5(coalesce(string_agg(x::text, '|' order by x::text), '')) as h from owner_decision x");
      const before = await decisions();
      const c = new pg.Client({ connectionString: w.t.fixtureUrl });
      await c.connect();
      let outcome: string;
      try {
        await c.query("begin");
        expect((await c.query("select count(*)::int as n from package_revision where id = $1 and content_origin = 'fictional_fixture'", [sept.revisionId])).rows[0]).toEqual({ n: 1 });
        try {
          await c.query(
            `insert into owner_decision (package_revision_id, package_id, content_origin, curriculum_revision_id, academic_year_id, decision_kind, decision, owner_words, bound_manifest_sha256, visibility_scope, recorded_by_label, decided_on)
             select r.id, r.package_id, r.content_origin, r.curriculum_revision_id, r.academic_year_id, 'owner_acceptance', 'accepted', 'x', r.manifest_sha256, 'family_app', 'x', '2026-09-01'
               from package_revision r where r.id = $1`,
            [sept.revisionId],
          );
          outcome = "inserted";
        } catch (e) {
          outcome = (e as { code?: string }).code ?? "error";
        }
      } finally {
        await c.query("rollback").catch(() => undefined);
        await c.end();
      }
      expect(outcome).toBe("42501");
      expect(await decisions()).toEqual(before);
      expect((await fx(w.t, "select count(*)::int as n from owner_decision where decision_kind = 'owner_acceptance'"))[0]).toEqual({ n: 0 });
    });

    it("editorial records are immutable for every role (privileged fixture refused by trigger, runtime role by privilege)", async () => {
      for (const stmt of ["update editorial_workflow_event set note = 'x'", "delete from editorial_qa_gate", "truncate editorial_publication_event", "delete from owner_decision_attestation"]) {
        let e = "";
        try {
          await fx(w.t, stmt);
        } catch (x) {
          e = (x as { code?: string }).code ?? "error";
        }
        expect([stmt, e]).toEqual([stmt, "42501"]);
      }
    });
  });
});

describe("pinned sessions across withdrawal, restore and supersession", () => {
  // Arranged: September accepted and published (illustrated), parent A's PS 2026-09-03 session pinned, October created.
  isolatedWorld("edpinned", async (world) => {
    w = world;
    sept = await acceptedMonth(w, "2026-09", { illustrate: true });
    expect((await api.start(w.parentA, w.psA, START_PS_0903)).status).toBe(201);
    expect((await ed.post(w.ped, "/packages", { month: "2026-10", levels: ["PS", "GS"] })).status).toBe(201);
    return true;
  });

  it("a safety withdrawal stops NEW starts at once; the pinned session continues; only the owner restores", async () => {
    const wd = { manifestSha256: sept.sha, lessons: [{ level: "PS", date: "2026-09-03" }], reason: "[FICTIF] Retrait de sécurité de test" };
    expect(await code(await ed.post(w.ped, `/revisions/${sept.revisionId}/withdrawals`, wd))).toEqual([403, "step_up_required"]);
    await stepUp(w, w.ped);
    expect((await ed.post(w.ped, `/revisions/${sept.revisionId}/withdrawals`, wd)).status).toBe(200);
    expect(await code(await api.start(w.parentB, w.psB, { plannedLesson: { level: "PS", date: "2026-09-03" }, actualDate: "2026-09-03" }))).toEqual([409, "lesson_not_available"]);
    const open = (await fx<{ id: string }>(w.t, "select id::text from learning_session where child_id = $1 and status = 'in_progress'", [w.psA]))[0]!;
    expect((await api.event(w.parentA, open.id, { kind: "activity_done", activityIndex: 1, actualDate: "2026-09-03" })).status).toBeLessThan(300);
    await stepUp(w, w.ped);
    expect(await code(await ed.post(w.ped, `/revisions/${sept.revisionId}/restorations`, { manifestSha256: sept.sha, lessons: null }))).toEqual([403, "forbidden"]);
    await stepUp(w, w.owner);
    expect((await ed.post(w.owner, `/revisions/${sept.revisionId}/restorations`, { manifestSha256: sept.sha, lessons: null })).status).toBe(200);
    expect((await api.start(w.parentB, w.psB, { plannedLesson: { level: "PS", date: "2026-09-03" }, actualDate: "2026-09-03" })).status).toBe(201);
  });

  it("a NEW revision of a published month stops new starts (latest-revision rule) and leaves pinned sessions unchanged; the old one cannot be restored", async () => {
    await setLearningClock(w.t.fixtureUrl, "2026-09-04");
    const stale = await ed.post(w.ped, "/packages/TK-PKG-2026-09-FICTIF/revisions", { expectedLatestRevisionNo: 0, lessons: await monthLessons(w.t, "2026-09"), assets: [] });
    expect(await code(stale)).toEqual([409, "revision_not_latest"]);
    expect(await current("PS", "2026-09-04")).not.toBeNull();
    const rev2 = await importMonth(w, "2026-09", { variant: "révision 2", expected: 1, create: false });
    expect(rev2.revisionNo).toBe(2);
    // NEW starts of the whole month stop at once (the UI warns before an import, D3).
    expect(await current("PS", "2026-09-04")).toBeNull();
    expect(await current("PS", "2026-09-03")).toBeNull();
    const open = (await fx<{ id: string }>(w.t, "select id::text from learning_session where child_id = $1 and status = 'in_progress'", [w.psA]))[0]!;
    expect((await api.event(w.parentA, open.id, { kind: "activity_done", activityIndex: 2, actualDate: "2026-09-03" })).status).toBeLessThan(300);
    const pinned = await fx<{ planned_lesson_revision_id: string; package_revision_id: string }>(
      w.t,
      "select s.planned_lesson_revision_id::text, l.package_revision_id::text from learning_session s join lesson_revision l on l.id = s.planned_lesson_revision_id where s.child_id = $1",
      [w.psA],
    );
    expect(pinned.every((p) => p.package_revision_id === sept.revisionId)).toBe(true);
    await stepUp(w, w.owner);
    expect(await code(await ed.post(w.owner, `/revisions/${sept.revisionId}/restorations`, { manifestSha256: sept.sha, lessons: null }))).toEqual([409, "revision_not_latest"]);
    // Gating follows the CURRENT acceptance: September's latest revision has none -> no October import.
    expect(await code(await ed.post(w.ped, "/packages/TK-PKG-2026-10-FICTIF/revisions", { expectedLatestRevisionNo: 0, lessons: await monthLessons(w.t, "2026-10"), assets: [] }))).toEqual([
      409,
      "month_not_started",
    ]);
    // The new revision goes through the whole gate again, then becomes the startable one.
    await makeReady(w, rev2);
    expect((await decide(w, rev2)).status).toBe(201);
    expect(await current("PS", "2026-09-04")).toBe((await fx<{ id: string }>(w.t, "select id::text from lesson_revision where package_revision_id = $1 and level = 'PS' and lesson_date = '2026-09-04'", [rev2.revisionId]))[0]!.id);
  });
});

describe("safety withdrawal and restore scopes (R86 / migration 0019): explicit lessons and the whole revision, refusals change nothing", () => {
  // Arranged: September accepted and published, parent A's PS 2026-09-03 session pinned.
  isolatedWorld("edwithdraw", async (world) => {
    w = world;
    sept = await acceptedMonth(w, "2026-09");
    expect((await api.start(w.parentA, w.psA, START_PS_0903)).status).toBe(201);
    return true;
  });
  const withdrawals = () => `/revisions/${sept.revisionId}/withdrawals`;
  const restorations = () => `/revisions/${sept.revisionId}/restorations`;
  const available = async () => (await fx<{ n: number }>(w.t, "select count(*)::int as n from lesson_revision l where l.package_revision_id = $1 and public.teka_lesson_revision_is_publishable(l.id)", [sept.revisionId]))[0]!.n;
  const lessonId = async (level: string, date: string) => (await fx<{ id: string }>(w.t, "select id::text from lesson_revision where package_revision_id = $1 and level = $2 and lesson_date = $3::date", [sept.revisionId, level, date]))[0]!.id;
  const unconsumed = async (sessionId: string) => (await fx<{ n: number }>(w.t, "select count(*)::int as n from auth_step_up where session_id = $1 and consumed_at is null and method = 'password_totp'", [sessionId]))[0]!.n;
  const REASON = "[FICTIF] Retrait ciblé de test";

  it("refusals BEFORE any withdrawal: malformed scopes, wrong roles, a stale manifest, a stale or missing proof -> exact codes, nothing written, the proof not consumed", async () => {
    const valid = { manifestSha256: sept.sha, lessons: [{ level: "PS", date: "2026-09-04" }], reason: REASON };
    await stepUp(w, w.ped);
    await unchangedEditorial(w.t, async () => {
      // Malformed scopes (contract): impossible day, unknown level, extra field, empty list, empty reason.
      for (const lessons of [[{ level: "PS", date: "2026-09-31" }], [{ level: "MS", date: "2026-09-04" }], [{ level: "PS", date: "2026-09-04", extra: 1 }], []]) {
        const [status] = await code(await ed.post(w.ped, withdrawals(), { ...valid, lessons }));
        expect([JSON.stringify(lessons), status]).toEqual([JSON.stringify(lessons), 422]);
      }
      expect(await code(await ed.post(w.ped, withdrawals(), { ...valid, reason: " " }))).toEqual([422, "validation_failed"]);
      // Duplicates pass the contract; SQL refuses them (editorial_invalid_request) before the proof.
      expect(await code(await ed.post(w.ped, withdrawals(), { ...valid, lessons: [valid.lessons[0], valid.lessons[0]] }))).toEqual([422, "validation_failed"]);
      // All-or-nothing: one listed lesson that this revision does not publish refuses the whole list.
      expect(await code(await ed.post(w.ped, withdrawals(), { ...valid, lessons: [valid.lessons[0], { level: "GS", date: "2026-10-01" }] }))).toEqual([409, "lesson_not_published"]);
      expect(await code(await ed.post(w.ped, withdrawals(), { ...valid, manifestSha256: "f".repeat(64) }))).toEqual([409, "manifest_mismatch"]);
      // Wrong roles: no editorial role at all.
      for (const who of [w.superadmin, w.parentA]) expect(await code(await ed.post(who, withdrawals(), valid))).toEqual([403, "forbidden"]);
      // The owner holds the capability but has no fresh proof.
      expect(await code(await ed.post(w.owner, withdrawals(), valid))).toEqual([403, "step_up_required"]);
    });
    expect(await unconsumed(w.ped.sessionId)).toBe(1);
    // A STALE proof (labelled age arrangement): refused, nothing written.
    expect(await age(w.t, "update auth_step_up set verified_at = verified_at - interval '601 seconds' where session_id = $1 and consumed_at is null and method = 'password_totp'", [w.ped.sessionId])).toBe(1);
    await unchangedEditorial(w.t, async () => {
      expect(await code(await ed.post(w.ped, withdrawals(), valid))).toEqual([403, "step_up_required"]);
    });
    expect(await available()).toBe(44);
  });

  it("an EXPLICIT lesson list (the R86 path): exactly the listed lessons are withdrawn, once, with the actor, role, consumed proof and reason; the pinned session continues", async () => {
    const before = await available();
    const scope = [
      { level: "PS", date: "2026-09-03" },
      { level: "GS", date: "2026-09-03" },
    ];
    await stepUp(w, w.ped);
    const r = await ed.post(w.ped, withdrawals(), { manifestSha256: sept.sha, lessons: scope, reason: REASON });
    expect(r.status).toBe(200);
    const b = await json<{ packageRevisionId: string; withdrawnLessons: number; operationId: string; superseded: boolean }>(r);
    expect([b.packageRevisionId, b.withdrawnLessons, b.superseded]).toEqual([sept.revisionId, 2, false]);
    const events = await fx(
      w.t,
      "select e.kind, e.level || ':' || e.lesson_date::text as k, e.lesson_revision_id::text as l, e.actor_user_id::text as actor, e.actor_role as role, e.session_id::text as session, (select s.consumed_at is not null from auth_step_up s where s.id = e.step_up_id) as consumed, e.reason from editorial_publication_event e where e.operation_id = $1 order by 2",
      [b.operationId],
    );
    const ev = (k: string, l: string) => ({ kind: "withdrawn", k, l, actor: w.ped.userId, role: "pedagogical_admin", session: w.ped.sessionId, consumed: true, reason: REASON });
    expect(events).toEqual([ev("GS:2026-09-03", await lessonId("GS", "2026-09-03")), ev("PS:2026-09-03", await lessonId("PS", "2026-09-03"))]);
    expect(await available()).toBe(before - 2);
    expect([await current("PS", "2026-09-03"), await current("GS", "2026-09-03")]).toEqual([null, null]);
    expect(await current("PS", "2026-09-04")).toBe(await lessonId("PS", "2026-09-04"));
    expect(await code(await api.start(w.parentB, w.psB, START_PS_0903))).toEqual([409, "lesson_not_available"]);
    const open = (await fx<{ id: string }>(w.t, "select id::text from learning_session where child_id = $1 and status = 'in_progress'", [w.psA]))[0]!;
    expect((await api.event(w.parentA, open.id, { kind: "activity_done", activityIndex: 1, actualDate: "2026-09-03" })).status).toBeLessThan(300);
    // The same list again: nothing left to withdraw (fresh proof) -> 409, nothing written, proof kept.
    await stepUp(w, w.ped);
    const kept = await unconsumed(w.ped.sessionId);
    await unchangedEditorial(w.t, async () => {
      expect(await code(await ed.post(w.ped, withdrawals(), { manifestSha256: sept.sha, lessons: scope, reason: REASON }))).toEqual([409, "lesson_not_published"]);
    });
    expect(await unconsumed(w.ped.sessionId)).toBe(kept);
  });

  it("the WHOLE revision (lessons null) withdraws every lesson still published; explicit then whole restores by the owner bring them back, each exactly once", async () => {
    const before = await available();
    expect(before).toBeGreaterThan(1);
    await stepUp(w, w.owner);
    const all = await ed.post(w.owner, withdrawals(), { manifestSha256: sept.sha, lessons: null, reason: "[FICTIF] Retrait complet de test" });
    expect(all.status).toBe(200);
    expect((await json<{ withdrawnLessons: number }>(all)).withdrawnLessons).toBe(before);
    expect(await available()).toBe(0);
    // Wrong role for a restore, then an explicit restore of ONE lesson by the owner.
    await stepUp(w, w.ped);
    expect(await code(await ed.post(w.ped, restorations(), { manifestSha256: sept.sha, lessons: [{ level: "PS", date: "2026-09-03" }] }))).toEqual([403, "forbidden"]);
    await stepUp(w, w.owner);
    const one = await ed.post(w.owner, restorations(), { manifestSha256: sept.sha, lessons: [{ level: "PS", date: "2026-09-03" }] });
    expect([one.status, (await json<{ restoredLessons: number }>(one)).restoredLessons]).toEqual([200, 1]);
    expect(await current("PS", "2026-09-03")).toBe(await lessonId("PS", "2026-09-03"));
    expect(await available()).toBe(1);
    // That lesson is no longer withdrawn; an impossible day; a stale manifest: refused, nothing written.
    await stepUp(w, w.owner);
    await unchangedEditorial(w.t, async () => {
      expect(await code(await ed.post(w.owner, restorations(), { manifestSha256: sept.sha, lessons: [{ level: "PS", date: "2026-09-03" }] }))).toEqual([409, "lesson_not_withdrawn"]);
      expect(await code(await ed.post(w.owner, restorations(), { manifestSha256: sept.sha, lessons: [{ level: "PS", date: "2027-02-29" }] }))).toEqual([422, "validation_failed"]);
      expect(await code(await ed.post(w.owner, restorations(), { manifestSha256: "f".repeat(64), lessons: null }))).toEqual([409, "manifest_mismatch"]);
    });
    const rest = await ed.post(w.owner, restorations(), { manifestSha256: sept.sha, lessons: null });
    expect([rest.status, (await json<{ restoredLessons: number }>(rest)).restoredLessons]).toEqual([200, 43]);
    expect(await available()).toBe(44);
    expect((await api.start(w.parentB, w.psB, START_PS_0903)).status).toBe(201);
    // Nothing is withdrawn any more: a whole restore is refused.
    await stepUp(w, w.owner);
    await unchangedEditorial(w.t, async () => {
      expect(await code(await ed.post(w.owner, restorations(), { manifestSha256: sept.sha, lessons: null }))).toEqual([409, "lesson_not_withdrawn"]);
    });
    // History is append-only: every withdrawal and restoration of this revision is kept.
    expect(await fx(w.t, "select kind, count(*)::int as n from editorial_publication_event where package_revision_id = $1 and kind in ('withdrawn', 'restored') group by 1 order by 1", [sept.revisionId])).toEqual([
      { kind: "restored", n: 44 },
      { kind: "withdrawn", n: 44 },
    ]);
  });
});

describe("hidden acceptance and the owner's later visibility change (Root Q7)", () => {
  // Arranged: September accepted and published, October created.
  isolatedWorld("edhidden", async (world) => {
    w = world;
    sept = await acceptedMonth(w, "2026-09");
    expect((await ed.post(w.ped, "/packages", { month: "2026-10", levels: ["PS", "GS"] })).status).toBe(201);
    return true;
  });

  it("a hidden acceptance publishes nothing; only the owner with a fresh proof makes it visible, once", async () => {
    const oct = await importMonth(w, "2026-10", { create: false });
    await makeReady(w, oct);
    const r = await decide(w, oct, { visibility: "hidden" });
    expect([r.status, (await json<{ publishedLessons: number }>(r)).publishedLessons]).toEqual([201, 0]);
    expect((await fx(w.t, "select count(*)::int as n from published_lesson where package_revision_id = $1", [oct.revisionId]))[0]).toEqual({ n: 0 });
    const body = { manifestSha256: oct.sha, ownerWords: "[FICTIF] Rendre visible (test)" };
    await stepUp(w, w.ped);
    expect(await code(await ed.post(w.ped, `/revisions/${oct.revisionId}/visibility`, body))).toEqual([403, "forbidden"]);
    expect(await code(await ed.post(w.owner, `/revisions/${oct.revisionId}/visibility`, body))).toEqual([403, "step_up_required"]);
    await stepUp(w, w.owner);
    const v = await ed.post(w.owner, `/revisions/${oct.revisionId}/visibility`, body);
    expect(v.status).toBe(200);
    expect((await json<{ publishedLessons: number }>(v)).publishedLessons).toBeGreaterThan(0);
    await stepUp(w, w.owner);
    expect(await code(await ed.post(w.owner, `/revisions/${oct.revisionId}/visibility`, body))).toEqual([409, "visibility_not_hidden"]);
  });
});

describe("assets and import bounds", () => {
  // Arranged: September accepted and published, October created with its first revision imported.
  isolatedWorld("edassets", async (world) => {
    w = world;
    sept = await acceptedMonth(w, "2026-09");
    expect((await ed.post(w.ped, "/packages", { month: "2026-10", levels: ["PS", "GS"] })).status).toBe(201);
    expect((await importMonth(w, "2026-10", { create: false })).revisionNo).toBe(1);
    return true;
  });

  it("refuses an asset whose bytes are not a fully decodable single-frame raster, or a mislabelled one", async () => {
    const bad = { ...assetBody(), bytesBase64: ASSET.bytes.subarray(0, 200).toString("base64") };
    const r = await ed.post(w.ped, "/packages/TK-PKG-2026-10-FICTIF/revisions", { expectedLatestRevisionNo: 1, lessons: await monthLessons(w.t, "2026-10"), assets: [bad] });
    expect(await code(r)).toEqual([422, "asset_invalid"]);
    const notFictif = { ...assetBody(), altFr: "Sans mention" };
    expect(
      await code(await ed.post(w.ped, "/packages/TK-PKG-2026-10-FICTIF/revisions", { expectedLatestRevisionNo: 1, lessons: await monthLessons(w.t, "2026-10", { illustrate: ASSET.mediaSha256 }), assets: [notFictif] })),
    ).toEqual([422, "fixture_label_required"]);
  });
});

describe("impossible calendar dates (D2-EDITORIAL-IMPOSSIBLE-CALENDAR-DATE): a safe French 422 (404 in a path) before any SQL cast, never 500; real days unchanged", () => {
  // Arranged: September accepted and published; October created, one ready revision presented to the owner.
  const arranged = isolatedWorld("eddates", async (world) => {
    w = world;
    sept = await acceptedMonth(w, "2026-09");
    expect((await ed.post(w.ped, "/packages", { month: "2026-10", levels: ["PS", "GS"] })).status).toBe(201);
    const oct = await importMonth(w, "2026-10", { create: false });
    await makeReady(w, oct);
    const pid = await present(w, oct);
    const [first] = await monthLessons(w.t, "2026-10", { levels: ["PS"] });
    return { oct, pid, realOctDay: first!.date };
  });
  const safe422 = async (r: Response, leak: string) => {
    const text = await r.clone().text();
    const p = JSON.parse(text) as { code?: string; title?: string; errors?: { code: string }[] };
    expect([r.status, p.code, p.title]).toEqual([422, "validation_failed", "Données invalides"]);
    expect(p.errors).toEqual(expect.arrayContaining([expect.objectContaining({ code: "invalid_date" })]));
    for (const s of [leak, "22008", "date/time", "out of range"]) expect([s, text.includes(s)]).toEqual([s, false]);
  };

  it("findings: 2026-09-31 and 2027-02-29 are 422 invalid_date and change nothing; a real day of the revision is recorded (positive control)", async () => {
    const { oct, realOctDay } = arranged.s;
    const finding = (date: string) => ed.post(w.ped, `/revisions/${oct.revisionId}/findings`, { manifestSha256: oct.sha, severity: "minor", category: "other", level: "PS", date, body: "[FICTIF] Remarque datée (test)" });
    await unchangedEditorial(w.t, async () => {
      for (const d of ["2026-09-31", "2027-02-29", "2026-10-32"]) await safe422(await finding(d), d);
    });
    expect((await finding(realOctDay)).status).toBe(201);
  });

  it("decision subset, withdrawal and restoration scopes: an impossible day is 422 before the proof is consumed", async () => {
    const { oct, pid } = arranged.s;
    await stepUp(w, w.owner);
    await unchangedEditorial(w.t, async () => {
      await safe422(
        await ed.post(w.owner, `/presentations/${pid}/decision`, { manifestSha256: oct.sha, decision: "accepted_subset", acceptedScope: [{ level: "PS", date: "2026-10-31" }, { level: "GS", date: "2026-09-31" }], visibility: "hidden", ownerWords: OWNER_WORDS }),
        "2026-09-31",
      );
      await safe422(await ed.post(w.owner, `/revisions/${sept.revisionId}/withdrawals`, { manifestSha256: sept.sha, lessons: [{ level: "PS", date: "2026-09-31" }], reason: "[FICTIF] Retrait daté (test)" }), "2026-09-31");
      await safe422(await ed.post(w.owner, `/revisions/${sept.revisionId}/restorations`, { manifestSha256: sept.sha, lessons: [{ level: "GS", date: "2027-02-29" }] }), "2027-02-29");
    });
    expect((await fx<{ n: number }>(w.t, "select count(*)::int as n from auth_step_up where session_id = $1 and consumed_at is null and method = 'password_totp'", [w.owner.sessionId]))[0]!.n).toBe(1);
  });

  it("an import naming a lesson on an impossible day is 422 invalid_date before the slot lookup; the lesson read path answers 404 for an impossible day and 200 for a real one", async () => {
    const lessons = await monthLessons(w.t, "2026-10");
    const bad = { ...lessons[0]!, date: "2026-10-32", lessonId: `TK-LSN-${lessons[0]!.level}-2026-10-32` };
    await unchangedEditorial(w.t, async () => {
      await safe422(await ed.post(w.ped, "/packages/TK-PKG-2026-10-FICTIF/revisions", { expectedLatestRevisionNo: 1, lessons: [bad, ...lessons.slice(1)], assets: [] }), "2026-10-32");
    });
    const { oct, realOctDay } = arranged.s;
    expect(await code(await ed.get(w.ped, `/revisions/${oct.revisionId}/lessons/PS/2026-09-31`))).toEqual([404, "not_found"]);
    expect((await ed.get(w.ped, `/revisions/${oct.revisionId}/lessons/PS/${realOctDay}`)).status).toBe(200);
  });
});

describe("finding lineage across revisions (D2-BLOCKING-FINDING-LINEAGE)", () => {
  // Arranged: September accepted and published, October accepted HIDDEN (its latest revision is accepted).
  isolatedWorld("edlineage", async (world) => {
    w = world;
    sept = await acceptedMonth(w, "2026-09");
    await acceptedMonth(w, "2026-10", { visibility: "hidden" });
    return true;
  });
  type LineageFinding = { findingId: string; revisionNo: number; carried: boolean; open: boolean; severity: string; resolution: string | null };
  const declare = (rev: Revision, gate: string) =>
    ed.post(w.ped, `/revisions/${rev.revisionId}/gates`, {
      manifestSha256: rev.sha,
      gate,
      outcome: "pass",
      evidenceSha256: "0".repeat(63) + "1",
      evidenceReference: "[FICTIF] Rapport de test",
      declaration: `[FICTIF] Déclaration de test (${gate}) ; aucune validation réelle.`,
    });
  const t = (rev: Revision, action: string) => ed.post(w.ped, `/revisions/${rev.revisionId}/transitions`, { manifestSha256: rev.sha, action });

  it("blocking finding on r1 -> changes requested -> an UNCHANGED r2 with its four gates cannot be ready or presented until an explicit resolution bound to r2; later review evidence prevents a stale approval", async () => {
    // October's latest revision is accepted (hidden acceptance, arranged): November may start.
    expect((await ed.post(w.ped, "/packages", { month: "2026-11", levels: ["PS", "GS"] })).status).toBe(201);
    const r1 = await importMonth(w, "2026-11", { create: false });
    expect((await t(r1, "submit_for_review")).status).toBe(200);
    const f = await ed.post(w.owner, `/revisions/${r1.revisionId}/findings`, { manifestSha256: r1.sha, severity: "blocking", category: "content", body: "[FICTIF] Correction demandée (test de lignée)" });
    expect(f.status).toBe(201);
    const fid = (await json<{ findingId: string }>(f)).findingId;
    expect((await t(r1, "request_changes")).status).toBe(200);

    // r2: the SAME lessons (byte-identical content), a new immutable revision.
    const imp = await ed.post(w.ped, "/packages/TK-PKG-2026-11-FICTIF/revisions", { expectedLatestRevisionNo: 1, lessons: await monthLessons(w.t, "2026-11"), assets: [] });
    expect(imp.status).toBe(201);
    const b = await json<{ packageRevisionId: string; manifestSha256: string; revisionNo: number }>(imp);
    const r2: Revision = { packageId: r1.packageId, revisionId: b.packageRevisionId, sha: b.manifestSha256, revisionNo: b.revisionNo };
    const hashes = (rev: Revision) => fx(w.t, "select array_agg(content_sha256 order by level, lesson_date) as h from lesson_revision where package_revision_id = $1", [rev.revisionId]);
    expect(await hashes(r2)).toEqual(await hashes(r1));
    // The r1 finding is carried (read, never copied) and still open for r2.
    const v2 = await json<{ findings: LineageFinding[] }>(await ed.get(w.ped, `/revisions/${r2.revisionId}`));
    expect(v2.findings).toEqual([expect.objectContaining({ findingId: fid, revisionNo: 1, carried: true, open: true, severity: "blocking", resolution: null })]);
    // r2 goes through review with ALL four gates passed: still not ready, not presentable.
    expect((await t(r2, "submit_for_review")).status).toBe(200);
    for (const g of ["pedagogical", "linguistic", "media"]) expect((await declare(r2, g)).status).toBe(201);
    const gates = await fx<{ gate: string; outcome: string }>(w.t, "select distinct on (gate) gate, outcome from editorial_qa_gate where package_revision_id = $1 order by gate, id desc", [r2.revisionId]);
    expect(gates.map((g) => `${g.gate}:${g.outcome}`).sort()).toEqual(["linguistic:pass", "media:pass", "pedagogical:pass", "technical:pass"]);
    expect(await code(await t(r2, "mark_ready_for_owner"))).toEqual([409, "open_blocking_findings"]);
    expect(await code(await ed.post(w.owner, `/revisions/${r2.revisionId}/presentations`, { manifestSha256: r2.sha }))).toEqual([409, "editorial_state_conflict"]);

    // 'resolved' on a superseded finding must name the LATER revision carrying the correction.
    const resolve = (resolvedIn: string | null) => ed.post(w.ped, `/findings/${fid}/resolution`, { resolution: "resolved", note: "[FICTIF] Corrigé (test de lignée)", resolvedInPackageRevisionId: resolvedIn });
    expect(await code(await resolve(null))).toEqual([422, "resolution_revision_required"]);
    expect(await code(await resolve(r1.revisionId))).toEqual([422, "resolution_revision_required"]);
    expect((await resolve(r2.revisionId)).status).toBe(200);
    // Relative to r1 it stays open (the correction is bound to the later r2); for r2 it is closed.
    const open = async (rev: Revision) => (await json<{ findings: LineageFinding[] }>(await ed.get(w.ped, `/revisions/${rev.revisionId}`))).findings.map((x) => [x.findingId, x.open, x.resolution]);
    expect([await open(r1), await open(r2)]).toEqual([[[fid, true, "resolved"]], [[fid, false, "resolved"]]]);
    expect((await t(r2, "mark_ready_for_owner")).status).toBe(200);

    // The owner summary carries the lineage evidence and its digest.
    const p1 = await ed.post(w.owner, `/revisions/${r2.revisionId}/presentations`, { manifestSha256: r2.sha });
    expect(p1.status).toBe(201);
    const s1 = await json<{ presentationId: string; findings: Record<string, number>; lineageFindings: Record<string, unknown>[]; reviewEvidenceSha256: string }>(p1);
    expect(s1.findings).toEqual({ total: 1, open: 0, openBlocking: 0, fromEarlierRevisions: 1 });
    expect(s1.lineageFindings).toEqual([
      expect.objectContaining({ findingId: fid, revisionNo: 1, carried: true, severity: "blocking", open: false, resolution: "resolved", resolutionRole: "pedagogical_admin", resolvedInRevisionNo: 2 }),
    ]);
    expect(s1.reviewEvidenceSha256).toMatch(/^[0-9a-f]{64}$/);

    // Later review evidence makes that presentation stale (a minor finding after it).
    const body = { manifestSha256: r2.sha, decision: "accepted", acceptedScope: null, visibility: "hidden", ownerWords: OWNER_WORDS };
    expect((await ed.post(w.ped, `/revisions/${r2.revisionId}/findings`, { manifestSha256: r2.sha, severity: "minor", category: "language", body: "[FICTIF] Remarque mineure après la présentation" })).status).toBe(201);
    await stepUp(w, w.owner);
    expect(await code(await ed.post(w.owner, `/presentations/${s1.presentationId}/decision`, body))).toEqual([409, "presentation_stale"]);
    // A still-open BLOCKING finding: a new presentation shows it, and an acceptance is refused.
    expect((await ed.post(w.owner, `/revisions/${r2.revisionId}/findings`, { manifestSha256: r2.sha, severity: "blocking", category: "safety", body: "[FICTIF] Bloquant après la mise en attente" })).status).toBe(201);
    const s2 = await json<{ presentationId: string; findings: Record<string, number> }>(await ed.post(w.owner, `/revisions/${r2.revisionId}/presentations`, { manifestSha256: r2.sha }));
    expect(s2.findings).toMatchObject({ total: 3, openBlocking: 1 });
    expect(await code(await ed.post(w.owner, `/presentations/${s2.presentationId}/decision`, body))).toEqual([409, "open_blocking_findings"]);
    // Nothing decided or published on November; the history is intact.
    expect((await fx(w.t, "select count(*)::int as n from owner_decision where package_id = 'TK-PKG-2026-11-FICTIF'"))[0]).toEqual({ n: 0 });
    expect((await fx(w.t, "select count(*)::int as n from editorial_finding where id = $1 and package_revision_id = $2", [fid, r1.revisionId]))[0]).toEqual({ n: 1 });
  });
});

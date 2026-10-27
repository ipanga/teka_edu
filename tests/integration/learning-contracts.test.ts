/**
 * Phase 3C.2 publication data contracts and fixture provenance on real PostgreSQL 17
 * (migration 0012), proven at the DATABASE level: the JS validation of the seeder is
 * bypassed on purpose by a raw writer on the labelled privileged fixture connection of
 * this disposable database (superuser: if the database refuses it, every role is refused).
 *
 * - Canonical state after migrations + the accepted curriculum import: ZERO packages,
 *   revisions, lessons, decisions and publications (planning is never content).
 * - The runtime role reads publication contracts only; it has no access to the test clock.
 * - Rows are immutable for every role; hashes, manifest scope and binding, package month,
 *   activities and links equal to the content, exact matrix tags (at commit), complete
 *   revisions (at commit).
 * - R9: fixture labels in the data; no owner acceptance can be written in a disposable
 *   database; only accepted, family-visible, latest, hash-bound revisions are published;
 *   a tampered hash makes a lesson unavailable.
 */
import pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { FIXTURE_NOTICE, type LessonContent } from "@/shared/contracts/lesson";
import { FICTIONAL_LESSONS } from "../fixtures/learning/lessons";
import { FIXTURE_PACKAGE_ID, seedFictionalLessons, setLearningClock } from "../fixtures/learning/seed";
import { failsWith, rawAdult, fictional, rows } from "./helpers/rls";
import { createTestDb, type TestDb } from "./helpers/test-db";

let t: TestDb;
let fx: pg.Client;
let app: pg.Client;
let rev: string;
const YEAR = "2026-2027";
const CONTENT_TABLES = ["monthly_package", "package_revision", "lesson_revision", "lesson_activity", "lesson_activity_competency", "owner_decision", "published_lesson"];

beforeAll(async () => {
  t = await createTestDb("learnsql");
  fx = new pg.Client({ connectionString: t.fixtureUrl });
  await fx.connect();
  app = new pg.Client({ connectionString: t.appUrl });
  await app.connect();
  rev = (await fx.query<{ id: string }>("select id from curriculum_revision where sealed")).rows[0]!.id;
});
afterAll(async () => {
  await fx?.end();
  await app?.end();
  await t?.drop();
});

/** SQLSTATE of a raw privileged transaction that must fail (rolled back); its CONSTRAINT name if any. */
async function rawFails(statements: [string, unknown[]?][]): Promise<string> {
  await fx.query("begin");
  try {
    for (const [s, p] of statements) await fx.query(s, p ?? []);
    await fx.query("commit");
  } catch (e) {
    await fx.query("rollback").catch(() => undefined);
    const x = e as { code?: string; constraint?: string };
    return x.constraint ? `${x.code}:${x.constraint}` : (x.code ?? "error");
  }
  throw new Error("raw transaction unexpectedly committed");
}

const sha = async (doc: unknown) => (await fx.query<{ h: string }>("select public.teka_jsonb_sha256($1::jsonb) as h", [JSON.stringify(doc)])).rows[0]!.h;

/** Statements of a raw package revision (no JS validation), with hooks to corrupt one part. */
async function rawRevision(
  pkg: string,
  lessons: LessonContent[],
  opts: { manifestLessons?: { level: string; date: string; contentSha256: string }[]; manifestSha?: string; dropLinks?: number; badActivityMinutes?: boolean } = {},
): Promise<[string, unknown[]][]> {
  const shas = await Promise.all(lessons.map((l) => sha(l)));
  const manifest = {
    packageId: pkg,
    revisionNo: 1,
    contentOrigin: "fictional_fixture",
    curriculumRevisionId: rev,
    month: "2026-10",
    levels: ["PS", "GS"],
    lessons: opts.manifestLessons ?? lessons.map((l, i) => ({ level: l.level, date: l.date, contentSha256: shas[i] })),
  };
  const out: [string, unknown[]][] = [
    ["insert into monthly_package (id, academic_year_id, curriculum_revision_id, month, levels, content_origin) values ($1, $2, $3, '2026-10', array['PS','GS'], 'fictional_fixture')", [pkg, YEAR, rev]],
    [
      "insert into package_revision (id, package_id, content_origin, curriculum_revision_id, academic_year_id, revision_no, manifest, manifest_sha256) values ('00000000-0000-4000-8000-000000000001', $1, 'fictional_fixture', $2, $3, 1, $4::jsonb, coalesce($5, public.teka_jsonb_sha256($4::jsonb)))",
      [pkg, rev, YEAR, JSON.stringify(manifest), opts.manifestSha ?? null],
    ],
  ];
  lessons.forEach((l, i) => {
    const lid = `00000000-0000-4000-8000-0000000001${String(i).padStart(2, "0")}`;
    out.push([
      "insert into lesson_revision (id, package_revision_id, package_id, content_origin, curriculum_revision_id, academic_year_id, level, lesson_date, content, content_sha256, activity_count) values ($1, '00000000-0000-4000-8000-000000000001', $2, 'fictional_fixture', $3, $4, $5, $6, $7::jsonb, public.teka_jsonb_sha256($7::jsonb), $8)",
      [lid, pkg, rev, YEAR, l.level, l.date, JSON.stringify(l), l.activities.length],
    ]);
    for (const a of l.activities) {
      out.push(["insert into lesson_activity (lesson_revision_id, activity_index, kind, optional, minutes) values ($1, $2, $3, $4, $5)", [lid, a.index, a.kind, a.optional, opts.badActivityMinutes ? a.minutes + 1 : a.minutes]]);
      a.competencies.forEach((c, k) => {
        if (opts.dropLinks !== undefined && a.index === 1 && k === opts.dropLinks) return;
        out.push([
          "insert into lesson_activity_competency (lesson_revision_id, activity_index, curriculum_revision_id, level, lesson_date, tag_kind, competency_id) values ($1, $2, $3, $4, $5, $6, $7)",
          [lid, a.index, rev, l.level, l.date, c.tagKind, c.competencyId],
        ]);
      });
    }
  });
  return out;
}

const PS21 = FICTIONAL_LESSONS.find((l) => l.level === "PS" && l.date === "2026-10-21")!;

describe("canonical state and privileges", () => {
  it("planning is not content: after migrations and the accepted import, every publication table is EMPTY (0 owner acceptances)", async () => {
    for (const table of CONTENT_TABLES) expect([table, (await fx.query<{ n: number }>(`select count(*)::int as n from ${table}`)).rows[0]!.n]).toEqual([table, 0]);
    expect((await fx.query<{ n: number }>("select count(*)::int as n from learning_test_clock")).rows[0]!.n).toBe(0);
  });

  it("the runtime role SELECTs the publication contracts only and cannot touch the test clock", async () => {
    const ids = await rawAdult(app, fictional("learnsql.priv"));
    for (const table of CONTENT_TABLES) {
      expect(await rows(app, ids, `select count(*)::int as n from ${table}`)).toEqual([{ n: 0 }]);
      expect(await failsWith(app, ids, `delete from ${table}`), table).toBe("42501");
    }
    expect(await failsWith(app, ids, "insert into monthly_package (id, academic_year_id, curriculum_revision_id, month, levels, content_origin) values ('TK-PKG-2026-10-FICTIF', $1, $2, '2026-10', array['PS'], 'fictional_fixture')", [YEAR, rev])).toBe("42501");
    expect(await failsWith(app, ids, "select * from learning_test_clock")).toBe("42501");
    expect(await failsWith(app, ids, "insert into learning_test_clock (id, today) values (1, '2026-10-01')")).toBe("42501");
    // The clock helpers: the real Kinshasa date without a fixture row; never forgeable by a session setting.
    expect(await rows(app, null, "select public.teka_learning_clock_is_fixed() as f, public.teka_is_disposable_database() as d")).toEqual([{ f: false, d: true }]);
    await setLearningClock(t.fixtureUrl, "2026-10-21");
    expect(await rows(app, null, "select public.teka_learning_today()::text as d, public.teka_learning_clock_is_fixed() as f")).toEqual([{ d: "2026-10-21", f: true }]);
    await setLearningClock(t.fixtureUrl, null);
    const real = await rows<{ ok: boolean }>(app, null, "select public.teka_learning_today() = (statement_timestamp() at time zone 'Africa/Kinshasa')::date as ok");
    expect(real).toEqual([{ ok: true }]);
  });
});

describe("database guards with the JS validation bypassed", () => {
  it("manifest SHA-256, manifest scope, content SHA / manifest binding and package month are enforced", async () => {
    expect(await rawFails(await rawRevision("TK-PKG-2026-10-A-FICTIF", [PS21], { manifestSha: "0".repeat(64) }))).toBe("23514:package_revision_manifest_sha_bound");
    expect(await rawFails(await rawRevision("TK-PKG-2026-10-B-FICTIF", [PS21], { manifestLessons: [{ level: "PS", date: "2026-11-02", contentSha256: "a".repeat(64) }] }))).toBe("23514:package_revision_manifest_scope");
    expect(await rawFails(await rawRevision("TK-PKG-2026-10-C-FICTIF", [PS21], { manifestLessons: [{ level: "PS", date: "2026-10-21", contentSha256: "a".repeat(64) }] }))).toBe("23514:lesson_revision_manifest_bound");
    // A lesson the manifest does not list (another eligible date of the month): refused.
    const other = { ...structuredClone(PS21), date: "2026-10-23", lessonId: "TK-LSN-PS-2026-10-23" } as LessonContent;
    expect(
      await rawFails([
        ...(await rawRevision("TK-PKG-2026-10-D-FICTIF", [PS21])),
        [
          "insert into lesson_revision (package_revision_id, package_id, content_origin, curriculum_revision_id, academic_year_id, level, lesson_date, content, content_sha256, activity_count) values ('00000000-0000-4000-8000-000000000001', 'TK-PKG-2026-10-D-FICTIF', 'fictional_fixture', $1, $2, 'PS', '2026-10-23', $3::jsonb, public.teka_jsonb_sha256($3::jsonb), 4)",
          [rev, YEAR, JSON.stringify(other)],
        ],
      ]),
    ).toBe("23514:lesson_revision_manifest_bound");
  });

  it("at COMMIT: a revision missing a manifest lesson, a lesson missing an activity link, a link that does not cover the slot tags", async () => {
    const two = [PS21, FICTIONAL_LESSONS.find((l) => l.level === "GS" && l.date === "2026-10-21")!];
    const full = await rawRevision("TK-PKG-2026-10-E-FICTIF", two);
    expect(await rawFails(full.filter((s) => !(s[0].startsWith("insert into lesson") && JSON.stringify(s[1]).includes("0000000101"))))).toBe("23514:package_revision_complete_at_commit");
    expect(await rawFails(await rawRevision("TK-PKG-2026-10-F-FICTIF", [PS21], { dropLinks: 0 }))).toMatch(/^23514:lesson_revision_(complete_at_commit|matrix_exact)$/);
    // A link that is not a planned tag of the slot: composite FK to lesson_slot_tag.
    const wrong = structuredClone<LessonContent>(PS21);
    wrong.activities[0]!.competencies.push({ tagKind: "focus", competencyId: "TK-PS-ART-VOX-03" });
    expect(await rawFails(await rawRevision("TK-PKG-2026-10-G-FICTIF", [wrong]))).toBe("23503:lesson_activity_competency_tag_fk");
  });

  it("activities equal their content; level shape; fixture labels in the data", async () => {
    expect(await rawFails(await rawRevision("TK-PKG-2026-10-H-FICTIF", [PS21], { badActivityMinutes: true }))).toBe("23514:lesson_activity_content_bound");
    const unlabelled = { ...structuredClone(PS21), title: "Le panier des grandes choses" } as LessonContent;
    expect(await rawFails(await rawRevision("TK-PKG-2026-10-I-FICTIF", [unlabelled]))).toBe("23514:lesson_revision_fixture_label");
    const noNotice = structuredClone<LessonContent>(PS21);
    delete noNotice.fixtureNotice;
    expect(await rawFails(await rawRevision("TK-PKG-2026-10-J-FICTIF", [noNotice]))).toBe("23514:lesson_revision_fixture_label");
    expect(await rawFails([["insert into monthly_package (id, academic_year_id, curriculum_revision_id, month, levels, content_origin) values ('TK-PKG-2026-10', $1, $2, '2026-10', array['PS'], 'fictional_fixture')", [YEAR, rev]]])).toBe("23514");
    // A canonical package can never carry the fixture label (and none exists in 3C).
    expect(await rawFails([["insert into monthly_package (id, academic_year_id, curriculum_revision_id, month, levels, content_origin) values ('TK-PKG-2026-10-FICTIF', $1, $2, '2026-10', array['PS'], 'canonical')", [YEAR, rev]]])).toBe("23514");
    expect(FIXTURE_NOTICE).toContain("non approuvée");
  });
});

describe("decisions, publication and immutability (R4, R9, owner item 20)", () => {
  let seeded: Awaited<ReturnType<typeof seedFictionalLessons>>;
  beforeAll(async () => {
    seeded = await seedFictionalLessons(t.fixtureUrl);
  });

  it("no owner acceptance can be written in a disposable database (no test or fixture imitates the owner); the pairing CHECK forbids a canonical fixture decision", async () => {
    const pr = seeded.packageRevisionId;
    const base = `insert into owner_decision (package_revision_id, package_id, content_origin, curriculum_revision_id, academic_year_id, decision_kind, decision, owner_words, bound_manifest_sha256, visibility_scope, recorded_by_label, decided_on)
                  select id, package_id, content_origin, curriculum_revision_id, academic_year_id, $2, 'accepted', $3, manifest_sha256, 'family_app', $4, '2026-10-01' from package_revision where id = $1`;
    expect(await rawFails([[base, [pr, "owner_acceptance", "J'accepte", "owner"]]])).toBe("42501");
    expect((await fx.query<{ n: number }>("select count(*)::int as n from owner_decision where decision_kind = 'owner_acceptance'")).rows[0]!.n).toBe(0);
  });

  it("only accepted, family-visible, latest, hash-bound revisions are published; a hidden or rejected decision publishes nothing", async () => {
    expect(await rows(app, null, "select public.teka_current_lesson('2026-2027', 'PS', '2026-10-21')::text as id")).toEqual([{ id: seeded.lessonRevisionIds["PS:2026-10-21"] }]);
    const hidden = await seedFictionalLessons(t.fixtureUrl, { lessons: [PS21], decision: { decision: "accepted", visibility: "hidden" } });
    // The newer (hidden) revision is the latest: the older one is no longer current, and the hidden one is not published.
    expect(await rows(app, null, "select public.teka_current_lesson('2026-2027', 'PS', '2026-10-21') as id")).toEqual([{ id: null }]);
    expect(
      await rawFails([
        [
          "insert into published_lesson (academic_year_id, level, lesson_date, lesson_revision_id, content_origin, package_revision_id, owner_decision_id) select '2026-2027', 'PS', '2026-10-21', $1, 'fictional_fixture', $2, d.id from owner_decision d where d.package_revision_id = $2 on conflict (academic_year_id, level, lesson_date) do update set lesson_revision_id = excluded.lesson_revision_id, package_revision_id = excluded.package_revision_id, owner_decision_id = excluded.owner_decision_id",
          [hidden.lessonRevisionIds["PS:2026-10-21"], hidden.packageRevisionId],
        ],
      ]),
    ).toBe("23514:published_lesson_publishable");
    const rejected = await seedFictionalLessons(t.fixtureUrl, { lessons: [PS21], decision: { decision: "rejected", visibility: "family_app" } });
    expect(await rows(app, null, "select public.teka_lesson_revision_is_publishable($1) as p", [rejected.lessonRevisionIds["PS:2026-10-21"]])).toEqual([{ p: false }]);
    // An accepted SUBSET publishes exactly its scope.
    const gs21 = FICTIONAL_LESSONS.find((l) => l.level === "GS" && l.date === "2026-10-21")!;
    const subset = await seedFictionalLessons(t.fixtureUrl, { lessons: [PS21, gs21], decision: { decision: "accepted_subset", visibility: "family_app", scope: [{ level: "GS", date: "2026-10-21" }] } });
    expect(await rows(app, null, "select public.teka_current_lesson('2026-2027', 'GS', '2026-10-21')::text as g, public.teka_current_lesson('2026-2027', 'PS', '2026-10-21')::text as p")).toEqual([
      { g: subset.lessonRevisionIds["GS:2026-10-21"], p: null },
    ]);
    expect((await fx.query<{ n: number }>("select count(*)::int as n from package_revision where package_id = $1", [FIXTURE_PACKAGE_ID])).rows[0]!.n).toBe(4);
  });

  it("every publication row is immutable for every role (superuser included); the current pointer cannot be truncated", async () => {
    for (const s of [
      "update monthly_package set month = '2026-11'",
      "delete from package_revision",
      "update lesson_revision set content_sha256 = repeat('0', 64)",
      "update lesson_activity set minutes = 1",
      "delete from lesson_activity_competency",
      "update owner_decision set decision = 'accepted'",
      "truncate lesson_revision cascade",
      "truncate published_lesson",
    ]) {
      expect(await rawFails([[s]]), s).toBe("42501");
    }
  });

  it("a tampered content hash (privileged replica-mode edit) makes the lesson unavailable instead of serving it", async () => {
    const gs = FICTIONAL_LESSONS.find((l) => l.level === "GS" && l.date === "2026-10-22")!;
    const s = await seedFictionalLessons(t.fixtureUrl, { lessons: [gs] });
    const lid = s.lessonRevisionIds["GS:2026-10-22"];
    expect(await rows(app, null, "select public.teka_current_lesson('2026-2027', 'GS', '2026-10-22')::text as id")).toEqual([{ id: lid }]);
    await fx.query("begin");
    await fx.query("set local session_replication_role = replica"); // LABELLED FIXTURE: simulated corruption
    await fx.query("update lesson_revision set content = jsonb_set(content, '{title}', '\"[FICTIF] altéré\"') where id = $1", [lid]);
    await fx.query("commit");
    expect(await rows(app, null, "select public.teka_current_lesson('2026-2027', 'GS', '2026-10-22') as id")).toEqual([{ id: null }]);
  });
});

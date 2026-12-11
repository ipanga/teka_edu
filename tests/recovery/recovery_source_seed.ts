/**
 * TEST-ONLY seed of the SYNTHETIC source cluster of deploy/ovh/backup/tests/integration_recovery_docker.py (not a
 * vitest suite; never run against a real database): the REAL repository code builds
 * teka_production exactly as production does (scripts/db/production/run.ts: migrate --fresh, curriculum, seal) on a
 * disposable, offline PostgreSQL 17.11 container. It runs inside a node container that shares ONLY that container's
 * loopback (`--network container:<source>`): no other network, no credential (trust auth on the disposable cluster).
 * The harness bundles this file with the repository's own esbuild (the transpiler tsx uses) and runs:
 *
 *   node seed.cjs base        migrator + accepted curriculum + production seal (real libraries)
 *   node seed.cjs editorial   AFTER deploy/ovh/backup/tests/fixtures/recovery_source_data.sql: the September acceptance
 *                             through the reviewed SQL definers as teka_app with the fixture's staff contexts (the
 *                             production-purpose lab's acceptMonth sequence), then one learning session of child one
 *                             through the app's own insert statements under the parent's RLS context.
 *
 * Prints one JSON line (counts, statuses, the class); never a row.
 *
 * Preflight (before ANY write, in each mode, re-read on the very connections that write): the harness starts the
 * disposable source with a unique per-run `cluster_name` (`teka_dbrec_src_<24 hex>`), writes a per-run 64-hex token
 * into `postgres.public.teka_dbrec_lab_sentinel` and passes both, with the cluster's `system_identifier`, in
 * TEKA_DBREC_SEED_CLUSTER_NAME / _SENTINEL / _SYSID. The seed refuses unless all three match exactly, the server is
 * the loopback one, and teka_production is in the state the mode expects (base: no user relation at all; editorial:
 * sealed here as canonical_production and holding the synthetic fixture's marker household). The env boolean alone
 * is never enough, and nothing here is wired into any production command.
 */
import pg from "pg";
import { importCurriculumOnClient } from "../../scripts/curriculum/import-lib";
import { runMigrationsOnClient } from "../../scripts/db/migrate-lib";
import { productionSeal } from "../../scripts/db/production/purpose-lib";
import { rehearsalLesson } from "../fixtures/editorial/rehearsal";
import type { SlotTag } from "@/shared/contracts/lesson";

const conn = (user: string, database = "teka_production") =>
  new pg.Client({ host: "127.0.0.1", port: 5432, user, database, application_name: "teka-dbrec-seed" });
type Who = { userId: string; sessionId: string };
const PED: Who = { userId: "a0000000-0000-4000-8000-000000000005", sessionId: "40000000-0000-4000-8000-000000000005" };
const OWNER: Who = { userId: "a0000000-0000-4000-8000-000000000004", sessionId: "40000000-0000-4000-8000-000000000004" };
const PARENT: Who = { userId: "a0000000-0000-4000-8000-000000000001", sessionId: "40000000-0000-4000-8000-000000000001" };
const CHILD = "f0000000-0000-4000-8000-000000000001";
const HOUSEHOLD = "d0000000-0000-4000-8000-000000000001";

type LabIdentity = { clusterName: string; sentinel: string; sysid: string };

function expectedLab(): LabIdentity {
  const env = process.env;
  if (env.TEKA_DBREC_SEED_DISPOSABLE !== "1") throw new Error("disposable seed only");
  const clusterName = env.TEKA_DBREC_SEED_CLUSTER_NAME ?? "";
  const sentinel = env.TEKA_DBREC_SEED_SENTINEL ?? "";
  const sysid = env.TEKA_DBREC_SEED_SYSID ?? "";
  if (!/^teka_dbrec_src_[0-9a-f]{24}$/.test(clusterName) || !/^[0-9a-f]{64}$/.test(sentinel) || !/^[1-9][0-9]{5,19}$/.test(sysid)) {
    throw new Error("lab identity missing or malformed");
  }
  return { clusterName, sentinel, sysid };
}

/** Re-read on `client` (a connection that is about to write): same server, same per-run cluster, same sentinel. */
async function assertLab(lab: LabIdentity, client: pg.Client): Promise<void> {
  const r = (await client.query<{ cn: string; addr: string | null; port: number | null }>(
    "select current_setting('cluster_name') as cn, host(inet_server_addr()) as addr, inet_server_port() as port",
  )).rows[0]!;
  if (r.cn !== lab.clusterName || r.addr !== "127.0.0.1" || r.port !== 5432) throw new Error("lab cluster identity mismatch");
  const probe = conn("postgres", "postgres");
  await probe.connect();
  try {
    const p = (await probe.query<{ cn: string; s: string; t: string[] }>(
      `select current_setting('cluster_name') as cn, (select system_identifier::text from pg_catalog.pg_control_system()) as s,
              array(select token from public.teka_dbrec_lab_sentinel) as t`,
    )).rows[0]!;
    if (p.cn !== lab.clusterName || p.s !== lab.sysid || p.t.length !== 1 || p.t[0] !== lab.sentinel) throw new Error("lab sentinel mismatch");
  } finally {
    await probe.end();
  }
}

async function base(): Promise<Record<string, unknown>> {
  const lab = expectedLab();
  const client = conn("teka_migrator");
  await client.connect();
  try {
    await assertLab(lab, client);
    const empty = (await client.query<{ n: string }>(
      "select count(*)::text as n from pg_catalog.pg_class c join pg_catalog.pg_namespace n on n.oid = c.relnamespace where n.nspname not in ('pg_catalog', 'information_schema', 'pg_toast') and n.nspname not like 'pg_temp%' and n.nspname not like 'pg_toast_temp%'",
    )).rows[0]!.n;
    if (empty !== "0") throw new Error("lab teka_production is not fresh");
    const sysid = (await client.query<{ s: string }>("select system_identifier::text as s from pg_catalog.pg_control_system()")).rows[0]!.s;
    if (sysid !== lab.sysid) throw new Error("lab cluster identity mismatch");
    const migrated = await runMigrationsOnClient(client);
    const curriculum = await importCurriculumOnClient(client);
    const seal = await productionSeal(client, { execute: true, expectedSystemIdentifier: sysid });
    const cls = (await client.query<{ c: string }>("select public.teka_database_purpose_class() as c")).rows[0]!.c;
    return { migrated, curriculum: { status: curriculum.status, revisionId: curriculum.revisionId }, seal: seal.status, class: cls };
  } finally {
    await client.end();
  }
}

async function inCtx<T>(app: pg.Client, who: Who, statement: string, params: unknown[]): Promise<T> {
  await app.query("begin");
  try {
    await app.query("select set_config('teka.session_id', $1, true), set_config('teka.user_id', $2, true), set_config('teka.ctx_xact', pg_current_xact_id()::text, true)", [
      who.sessionId,
      who.userId,
    ]);
    const r = await app.query<{ r: T }>(statement, params);
    await app.query("commit");
    return r.rows[0]!.r;
  } catch (e) {
    await app.query("rollback").catch(() => undefined);
    throw e;
  }
}

async function editorial(): Promise<Record<string, unknown>> {
  const lab = expectedLab();
  const admin = conn("postgres");
  const app = conn("teka_app");
  await admin.connect();
  await app.connect();
  try {
    await assertLab(lab, admin);
    await assertLab(lab, app);
    const state = (await admin.query<{ c: string; bound: boolean; marker: boolean }>(
      `select public.teka_database_purpose_class() as c,
              (select bool_and(system_identifier = $1) from database_purpose) as bound,
              exists (select 1 from household where id = $2::uuid) as marker`,
      [lab.sysid, HOUSEHOLD],
    )).rows[0]!;
    if (state.c !== "canonical_production" || state.bound !== true || state.marker !== true) throw new Error("lab teka_production is not the seeded synthetic source");
    const call = <T = Record<string, unknown>>(who: Who, expr: string, params: unknown[] = []) => inCtx<T>(app, who, `select ${expr} as r`, params);
    const month = "2026-09";
    const slots = (await admin.query<{ level: "PS" | "GS"; date: string }>(
      "select s.level, s.date::text as date from lesson_slot s join curriculum_revision r on r.id = s.curriculum_revision_id and r.sealed where s.month = $1 order by 1, 2",
      [month],
    )).rows;
    const lessons: Record<string, unknown>[] = [];
    for (const s of slots) {
      const tags = (await admin.query<{ kind: SlotTag["kind"]; competency_id: string; readiness_check: boolean }>(
        "select t.kind, t.competency_id, t.readiness_check from lesson_slot_tag t join curriculum_revision r on r.id = t.curriculum_revision_id and r.sealed where t.level = $1 and t.date = $2::date",
        [s.level, s.date],
      )).rows;
      const l = rehearsalLesson(s.level, s.date, tags.map((x) => ({ kind: x.kind, competencyId: x.competency_id, readinessCheck: x.readiness_check }))) as unknown as Record<string, unknown>;
      l.title = `Guide de laboratoire de reprise ${s.level} ${s.date}`;
      lessons.push(l);
    }
    await call(PED, "public.teka_editorial_create_package($1, array['PS','GS'])", [month]);
    const imp = await call(PED, "public.teka_editorial_import_revision($1, 0, $2::jsonb, '[]'::jsonb)", [`TK-PKG-${month}`, JSON.stringify(lessons)]);
    const rev = { id: String(imp.packageRevisionId), sha: String(imp.manifestSha256) };
    await call(PED, "public.teka_editorial_transition($1::uuid, $2, 'submit_for_review', null)", [rev.id, rev.sha]);
    for (const g of ["pedagogical", "linguistic", "media"]) {
      await call(PED, "public.teka_editorial_declare_gate($1::uuid, $2, $3, 'pass', null, 'Référence de laboratoire', $4, 'human_self_attested', 'Relecture de laboratoire')", [
        rev.id,
        rev.sha,
        g,
        `Contrôle ${g} de laboratoire`,
      ]);
    }
    await call(PED, "public.teka_editorial_transition($1::uuid, $2, 'mark_ready_for_owner', null)", [rev.id, rev.sha]);
    const p = await call(OWNER, "public.teka_editorial_present($1::uuid, $2)", [rev.id, rev.sha]);
    // The owner's fresh password_totp step-up (the auth route inserts it; the guard stamps verified_at).
    await admin.query(
      "insert into auth_step_up (session_id, user_id, method, security_epoch) select $1, $2, 'password_totp', st.security_epoch from auth_security_state st where st.user_id = $2",
      [OWNER.sessionId, OWNER.userId],
    );
    const d = await call(OWNER, "public.teka_editorial_decide($1::uuid, $2, 'accepted', null, 'family_app', $3)", [p.presentationId, rev.sha, `J’accepte ce mois de laboratoire ${month}.`]);
    // One learning session of child one (PS), through the app's own statements under the parent's context.
    const plan = (await admin.query<{ id: string; d: string; n: number; origin: string; year: string; enr: string }>(
      `select l.id::text as id, l.lesson_date::text as d, l.activity_count as n, l.content_origin as origin, e.academic_year_id as year, e.id::text as enr
         from child_enrollment e join lesson_revision l on l.id = public.teka_current_lesson(e.academic_year_id, e.level, (select min(s.date) from lesson_slot s where s.level = e.level and s.month = $2))
        where e.child_id = $1`,
      [CHILD, month],
    )).rows[0]!;
    await app.query("begin");
    await app.query("select set_config('teka.session_id', $1, true), set_config('teka.user_id', $2, true), set_config('teka.ctx_xact', pg_current_xact_id()::text, true)", [
      PARENT.sessionId,
      PARENT.userId,
    ]);
    const sid = (await app.query<{ id: string }>(
      `insert into learning_session (household_id, child_id, enrollment_id, level, academic_year_id, planned_lesson_revision_id, planned_date, content_origin, started_on, activity_count, created_by_user_id)
       values ('d0000000-0000-4000-8000-000000000001', $1, $2, 'PS', $3, $4, $5::date, $6, public.teka_learning_today(), $7, $8) returning id::text as id`,
      [CHILD, plan.enr, plan.year, plan.id, plan.d, plan.origin, plan.n, PARENT.userId],
    )).rows[0]!.id;
    await app.query("insert into session_day_binding (child_id, actual_local_date, session_id, household_id) values ($1, public.teka_learning_today(), $2, 'd0000000-0000-4000-8000-000000000001')", [CHILD, sid]);
    await app.query(
      `insert into activity_event (household_id, child_id, session_id, planned_lesson_revision_id, kind, activity_index, source_lesson_revision_id, source_activity_index, actual_local_date, recorded_by_user_id, idempotency_key)
       values ('d0000000-0000-4000-8000-000000000001', $1, $2, $3, 'session_started', null, null, null, public.teka_learning_today(), $4, '60000000-0000-4000-8000-000000000001'),
              ('d0000000-0000-4000-8000-000000000001', $1, $2, $3, 'activity_done', 1, null, null, public.teka_learning_today(), $4, '60000000-0000-4000-8000-000000000002')`,
      [CHILD, sid, plan.id, PARENT.userId],
    );
    await app.query("commit");
    // An UNUSED owner step-up left behind: the recovery must invalidate it.
    await admin.query(
      "insert into auth_step_up (session_id, user_id, method, security_epoch) select $1, $2, 'password_totp', st.security_epoch from auth_security_state st where st.user_id = $2",
      [OWNER.sessionId, OWNER.userId],
    );
    const counts = (await admin.query<{ k: string; n: string }>(
      `select 'owner_decision' as k, count(*)::text as n from owner_decision union all select 'attestation', count(*)::text from owner_decision_attestation
       union all select 'published_lesson', count(*)::text from published_lesson union all select 'learning_session', count(*)::text from learning_session
       union all select 'activity_event', count(*)::text from activity_event`,
    )).rows;
    return { decision: d.decisionKind ?? null, scope: d.executionScope ?? null, counts: Object.fromEntries(counts.map((c) => [c.k, Number(c.n)])) };
  } finally {
    await app.end();
    await admin.end();
  }
}

async function main(): Promise<void> {
  expectedLab();
  const mode = process.argv[2] ?? "base";
  const out = mode === "editorial" ? await editorial() : await base();
  console.info(JSON.stringify({ mode, ...out }));
}

main().catch((e: unknown) => {
  const x = e as { name?: string; code?: string; message?: string };
  // Codes and constraint names only (the refusal messages of the definers are static and non-secret).
  console.error(JSON.stringify({ seed: "failed", name: x.name ?? "Error", code: x.code ?? "", message: String(x.message ?? "").slice(0, 160) }));
  process.exit(3);
});

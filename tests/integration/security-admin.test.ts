/**
 * Phase 07-C security stream: Superadmin staff-role revocation, restricted audit read and staff grant list (migration
 * 0029, src/server/admin/security.ts) through the REAL route handlers on a disposable PostgreSQL 17 database (real
 * Better Auth sessions, real MFA staff sessions, real step-up route, withActor, request context as teka_app), plus the
 * operator CLI mirror (scripts/operator/revoke-staff-lib.ts) and the SQL-level privilege boundaries.
 *
 * Gate: TEKA_V2_FOUNDATION=fixture is set ONLY inside this file and restored. Ground truth reads use the labelled
 * superuser fixture connection of THIS disposable database (never an authorisation assertion).
 */
import { randomUUID } from "node:crypto";
import pg from "pg";
import { afterAll, afterEach, describe, expect, it, vi } from "vitest";
import * as auditRoute from "@/app/api/v1/admin/security/audit/route";
import * as revokeRoute from "@/app/api/v1/admin/security/staff-grants/[grantId]/revocation/route";
import * as grantsRoute from "@/app/api/v1/admin/security/staff-grants/route";
import * as pilotRoute from "@/app/api/v2/pilot/editorial/[[...path]]/route";
import { parseAuditFilters } from "@/server/admin/security";
import { revokeStaff, RevokeRefused } from "../../scripts/operator/revoke-staff-lib";
import { closeTrackedClients, code, fx, isolatedWorld, json, makeStaff, stepUp, type Staff } from "./helpers/editorial";
import { resetRateLimits } from "./helpers/flows";
import { P, req } from "./helpers/learning";

const saved = process.env.TEKA_V2_FOUNDATION;
afterEach(async () => {
  await closeTrackedClients();
  vi.useRealTimers();
});
afterAll(() => {
  if (saved === undefined) delete process.env.TEKA_V2_FOUNDATION;
  else process.env.TEKA_V2_FOUNDATION = saved;
});

type Who = { cookie: string } | null;
const cookieOf = (w: Who) => (w ? { cookie: w.cookie } : {});
const api = {
  grants: (who: Who, q = "") => grantsRoute.GET(req("GET", `/api/v1/admin/security/staff-grants${q}`, cookieOf(who))),
  audit: (who: Who, q = "") => auditRoute.GET(req("GET", `/api/v1/admin/security/audit${q}`, cookieOf(who))),
  revoke: (who: Who, grantId: string, body: unknown = { reason: "[FICTIF] Retrait de rôle de test." }, headers: Record<string, string> = {}) =>
    revokeRoute.POST(req("POST", `/api/v1/admin/security/staff-grants/${grantId}/revocation`, { ...cookieOf(who), body, headers }), P({ grantId })),
};
type Grant = { grantId: string; userId: string; email: string; role: string; revokedAt: string | null; self: boolean };

describe("Superadmin security API (0029)", () => {
  const box = isolatedWorld("secadm", async (w) => {
    process.env.TEKA_V2_FOUNDATION = "fixture";
    return { hasAdmin: (await fx<{ ok: boolean }>(w.t, "select to_regprocedure('public.teka_admin_actor()') is not null as ok"))[0]!.ok };
  });
  const w = () => box.w;
  const grantOf = async (userId: string, role: string) =>
    (await fx<{ id: string }>(w().t, "select id::text as id from staff_role_grant where user_id = $1 and role = $2 and revoked_at is null", [userId, role]))[0]?.id ?? null;
  const auditRows = async (action: string, actor: string) =>
    fx<{ outcome: string; metadata: Record<string, unknown> | null; target_id: string | null; reason: string | null }>(
      w().t,
      "select outcome, metadata, target_id, reason from audit_event where action = $1 and actor_user_id = $2 order by id",
      [action, actor],
    );

  it("the API is closed (generic 404, no identity work) without the local fixture configuration", async () => {
    delete process.env.TEKA_V2_FOUNDATION;
    try {
      expect(await code(await api.grants(w().superadmin))).toEqual([404, "not_found"]);
      expect(await code(await api.audit(w().superadmin))).toEqual([404, "not_found"]);
      expect(await code(await api.revoke(w().superadmin, randomUUID()))).toEqual([404, "not_found"]);
      // Review M1: an invalid query string must not reveal the route either.
      expect(await code(await api.grants(null, "?bogus=1"))).toEqual([404, "not_found"]);
      expect(await code(await api.audit(null, "?bogus=1"))).toEqual([404, "not_found"]);
    } finally {
      process.env.TEKA_V2_FOUNDATION = "fixture";
    }
  });

  it("unauthorized access: anonymous 401; parent, pedagogical admin and editorial owner 403 on every function (denials audited, nothing revealed); a revocation by an editorial role changes nothing", async () => {
    const W = w();
    for (const call of [() => api.grants(null), () => api.audit(null), () => api.revoke(null, randomUUID())]) expect((await call()).status).toBe(401);
    const target = await grantOf(W.superadmin.userId, "superadmin");
    for (const who of [W.parentA, W.ped, W.owner, W.both]) {
      const r = [await api.grants(who), await api.audit(who), await api.revoke(who, target!)];
      for (const x of r) expect(await code(x)).toEqual([403, "forbidden"]);
      for (const x of r) expect(Object.keys(await json(x)).sort()).not.toContain("staffGrants");
    }
    expect(await grantOf(W.superadmin.userId, "superadmin")).toBe(target);
    // Each authenticated refusal left a 'denied' audit row (the parent is an adult like any other).
    expect((await auditRows("admin.audit.read", W.ped.userId)).map((r) => [r.outcome, r.metadata?.reason])).toEqual([["denied", "forbidden"]]);
    expect((await auditRows("admin.staff_role.revoke", W.owner.userId)).map((r) => [r.outcome, r.metadata?.reason])).toEqual([["denied", "forbidden"]]);
  });

  it("SQL boundary: teka_app has no SELECT on audit_event and no write on staff_role_grant; without a request context every function answers 'unauthenticated'; teka_editor / teka_authz / PUBLIC cannot execute them; the helper is owner-only", async () => {
    const app = new pg.Client({ connectionString: w().t.appUrl });
    await app.connect();
    try {
      await expect(app.query("select count(*) from audit_event")).rejects.toMatchObject({ code: "42501" });
      await expect(app.query("update staff_role_grant set revoked_at = now(), revoked_by_operator = 'x', revoke_reason = 'x'")).rejects.toMatchObject({ code: "42501" });
      await expect(app.query("select public.teka_admin_actor()")).rejects.toMatchObject({ code: "42501" });
      for (const q of [
        "select public.teka_admin_staff_grants(true) as r",
        `select public.teka_admin_revoke_staff_grant('${randomUUID()}'::uuid, 'x', null) as r`,
        "select public.teka_admin_audit_page(null, 10, null, null, null, null, null) as r",
      ]) {
        expect((await app.query<{ r: { status: string } }>(q)).rows[0]!.r).toEqual({ status: "unauthenticated" });
      }
      // A forged context (another transaction's id) is not a context.
      await app.query("begin");
      await app.query("select set_config('teka.session_id', $1, true), set_config('teka.user_id', $2, true), set_config('teka.ctx_xact', '1', true)", [w().superadmin.sessionId, w().superadmin.userId]);
      expect((await app.query<{ r: { status: string } }>("select public.teka_admin_audit_page(null, 10, null, null, null, null, null) as r")).rows[0]!.r).toEqual({ status: "unauthenticated" });
      await app.query("rollback");
    } finally {
      await app.end();
    }
    const acl = await fx<{ f: string; app: boolean; editor: boolean; authz: boolean; pub: boolean; sd: boolean; owner: string }>(
      w().t,
      `select p.proname as f, has_function_privilege('teka_app', p.oid, 'EXECUTE') as app, has_function_privilege('teka_editor', p.oid, 'EXECUTE') as editor,
              has_function_privilege('teka_authz', p.oid, 'EXECUTE') as authz, has_function_privilege('public', p.oid, 'EXECUTE') as pub, p.prosecdef as sd,
              pg_get_userbyid(p.proowner) as owner
         from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname like 'teka\\_admin\\_%' order by 1`,
    );
    expect(acl).toEqual([
      { f: "teka_admin_actor", app: false, editor: false, authz: false, pub: false, sd: false, owner: "teka_migrator" },
      { f: "teka_admin_audit_page", app: true, editor: false, authz: false, pub: false, sd: true, owner: "teka_migrator" },
      { f: "teka_admin_revoke_staff_grant", app: true, editor: false, authz: false, pub: false, sd: true, owner: "teka_migrator" },
      { f: "teka_admin_staff_grants", app: true, editor: false, authz: false, pub: false, sd: true, owner: "teka_migrator" },
    ]);
    const priv = await fx<{ sel: boolean; ed: boolean; az: boolean }>(
      w().t,
      "select has_table_privilege('teka_app', 'public.audit_event', 'SELECT') as sel, has_table_privilege('teka_editor', 'public.audit_event', 'SELECT') as ed, has_table_privilege('teka_authz', 'public.audit_event', 'SELECT') as az",
    );
    expect(priv).toEqual([{ sel: false, ed: false, az: false }]);
  });

  it("Superadmin reads: the staff grants (no secret) and keyset pages of the audit log (newest first, filters, <= 100), each read audited after the page", async () => {
    const W = w();
    const g = await api.grants(W.superadmin);
    expect(g.status).toBe(200);
    const grants = (await json<{ staffGrants: Grant[] }>(g)).staffGrants;
    expect(grants.find((x) => x.userId === W.superadmin.userId)).toMatchObject({ role: "superadmin", self: true, revokedAt: null });
    expect(grants.filter((x) => x.userId === W.both.userId).map((x) => x.role).sort()).toEqual(["editorial_owner", "pedagogical_admin"]);
    const raw = JSON.stringify(grants);
    expect(/secret|password|backup|token/i.test(raw)).toBe(false);
    const p1 = await json<{ events: { id: string; action: string }[]; nextBefore: string | null }>(await api.audit(W.superadmin, "?limit=3"));
    expect(p1.events).toHaveLength(3);
    expect(p1.events.map((e) => Number(e.id))).toEqual([...p1.events.map((e) => Number(e.id))].sort((a, b) => b - a));
    expect(p1.nextBefore).toBe(p1.events[2]!.id);
    const p2 = await json<{ events: { id: string }[] }>(await api.audit(W.superadmin, `?limit=3&before=${p1.nextBefore}`));
    expect(p2.events.every((e) => Number(e.id) < Number(p1.nextBefore))).toBe(true);
    const own = await json<{ events: { action: string; outcome: string }[] }>(await api.audit(W.superadmin, "?action=admin.&limit=100"));
    expect(own.events.every((e) => e.action.startsWith("admin."))).toBe(true);
    expect(own.events.some((e) => e.action === "admin.audit.read" && e.outcome === "success")).toBe(true);
    const denied = await json<{ events: { outcome: string }[] }>(await api.audit(W.superadmin, "?outcome=denied&limit=100"));
    expect(denied.events.length).toBeGreaterThan(0);
    expect(denied.events.every((e) => e.outcome === "denied")).toBe(true);
    for (const bad of ["?limit=0", "?limit=101", "?before=-1", "?action=DROP", "?outcome=maybe", "?since=yesterday", "?x=1", "?limit=1&limit=2", "?since=2026-12-09T00:00:00Z&until=2026-12-08T00:00:00Z"]) {
      expect([bad, ...(await code(await api.audit(W.superadmin, bad)))]).toEqual([bad, 400, "validation_failed"]);
    }
    const reads = await auditRows("admin.audit.read", W.superadmin.userId);
    expect(reads.filter((r) => r.outcome === "success").length).toBeGreaterThanOrEqual(4);
    expect(reads.find((r) => r.outcome === "success" && r.metadata?.limit === 3)?.metadata).toMatchObject({ limit: 3, rows: 3 });
  });

  it("revocation: needs a fresh step-up (consumed once), validates the reason, refuses an unknown or already revoked grant; the target's EXISTING sessions stop at their next request (editorial pilot API included); audited", async () => {
    const W = w();
    await resetRateLimits(W.h);
    const victim: Staff = await makeStaff(W.h, W.t, "secadm.victim", ["pedagogical_admin"]);
    const gid = (await grantOf(victim.userId, "pedagogical_admin"))!;
    expect((await pilotRoute.GET(req("GET", "/api/v2/pilot/editorial", { cookie: victim.cookie }))).status).not.toBe(401);
    expect(await code(await api.revoke(W.superadmin, gid))).toEqual([403, "step_up_required"]);
    expect(await grantOf(victim.userId, "pedagogical_admin")).toBe(gid);
    await stepUp(W, W.superadmin);
    expect(await code(await api.revoke(W.superadmin, gid, { reason: "" }))).toEqual([422, "validation_failed"]);
    expect(await code(await api.revoke(W.superadmin, gid, { reason: "x", extra: 1 }))).toEqual([422, "unknown_field"]);
    expect(await code(await api.revoke(W.superadmin, randomUUID()))).toEqual([404, "not_found"]);
    expect(await code(await api.revoke(W.superadmin, "not-a-uuid"))).toEqual([404, "not_found"]);
    expect(await code(await api.revoke(W.superadmin, gid, undefined, { "x-teka-editorial-actor": W.owner.userId }))).toEqual([409, "editorial_actor_mismatch"]);
    // The proof survived every refusal above (nothing was consumed before the write).
    const ok = await api.revoke(W.superadmin, gid);
    expect(ok.status).toBe(200);
    expect(await json(ok)).toMatchObject({ status: "revoked", grantId: gid, userId: victim.userId, role: "pedagogical_admin", sessionsEnded: 1, self: false });
    // One proof, one action.
    expect(await code(await api.revoke(W.superadmin, (await grantOf(W.both.userId, "pedagogical_admin"))!))).toEqual([403, "step_up_required"]);
    // The revoked role stops at the target's very next request: its session no longer exists.
    expect((await pilotRoute.GET(req("GET", "/api/v2/pilot/editorial", { cookie: victim.cookie }))).status).toBe(401);
    expect((await fx<{ n: number }>(W.t, "select count(*)::int as n from auth_session where user_id = $1", [victim.userId]))[0]!.n).toBe(0);
    const row = (await fx<{ by: string; why: string }>(W.t, "select revoked_by_operator as by, revoke_reason as why from staff_role_grant where id = $1", [gid]))[0]!;
    expect(row).toEqual({ by: `superadmin:${W.superadmin.userId}`, why: "[FICTIF] Retrait de rôle de test." });
    const audit = await auditRows("admin.staff_role.revoked", W.superadmin.userId);
    expect(audit.at(-1)).toMatchObject({ outcome: "success", target_id: victim.userId, reason: "[FICTIF] Retrait de rôle de test.", metadata: { grantId: gid, role: "pedagogical_admin", sessionsEnded: 1, self: false } });
    expect(typeof audit.at(-1)!.metadata!.stepUpId).toBe("string");
    await stepUp(W, W.superadmin);
    expect(await code(await api.revoke(W.superadmin, gid))).toEqual([409, "staff_grant_already_revoked"]);
    const denials = (await auditRows("admin.staff_role.revoke", W.superadmin.userId)).map((r) => r.metadata?.reason);
    expect(denials).toEqual(expect.arrayContaining(["step_up_required", "not_found", "already_revoked"]));
  });

  it("the last qualified Superadmin can never be removed (self-revocation refused, proof kept); with a second one, a Superadmin revokes another, whose session ends at once; one proof under concurrency revokes exactly one grant", async () => {
    const W = w();
    await resetRateLimits(W.h);
    const own = (await grantOf(W.superadmin.userId, "superadmin"))!;
    const unused = async () => (await fx<{ n: number }>(W.t, "select count(*)::int as n from auth_step_up where user_id = $1 and consumed_at is null", [W.superadmin.userId]))[0]!.n;
    await stepUp(W, W.superadmin);
    const before = await unused();
    expect(await code(await api.revoke(W.superadmin, own))).toEqual([409, "last_superadmin"]);
    expect(await unused()).toBe(before);
    // Exactly one unused proof for the concurrency case below.
    await fx(W.t, "update auth_step_up set consumed_at = now() where user_id = $1 and consumed_at is null and verified_at < (select max(verified_at) from auth_step_up where user_id = $1)", [W.superadmin.userId]);
    const sa2 = await makeStaff(W.h, W.t, "secadm.sa2", ["superadmin"]);
    // Concurrency: ONE proof of sa1, two parallel revocations of two different grants -> exactly one revoked.
    const e1 = await makeStaff(W.h, W.t, "secadm.e1", ["editorial_owner"]);
    const e2 = await makeStaff(W.h, W.t, "secadm.e2", ["editorial_owner"]);
    const [g1, g2] = [(await grantOf(e1.userId, "editorial_owner"))!, (await grantOf(e2.userId, "editorial_owner"))!];
    const both = await Promise.all([api.revoke(W.superadmin, g1), api.revoke(W.superadmin, g2)]);
    expect((await Promise.all(both.map(code))).map((c) => c.join(":")).sort()).toEqual(["200:", "403:step_up_required"]);
    expect([await grantOf(e1.userId, "editorial_owner"), await grantOf(e2.userId, "editorial_owner")].filter((x) => x === null)).toHaveLength(1);
    // sa2 revokes sa1 (sa2 stays qualified); sa1's session ends.
    await stepUp(W, sa2);
    const r = await api.revoke(sa2, own);
    expect(await json(r)).toMatchObject({ status: "revoked", role: "superadmin", self: false });
    expect((await api.grants(W.superadmin)).status).toBe(401);
    // sa2 is now the last one: self-revocation refused.
    await stepUp(W, sa2);
    expect(await code(await api.revoke(sa2, (await grantOf(sa2.userId, "superadmin"))!))).toEqual([409, "last_superadmin"]);
    expect((await auditRows("admin.staff_role.revoke", sa2.userId)).map((x) => [x.outcome, x.metadata?.reason, x.metadata?.self])).toEqual([["denied", "last_superadmin", true]]);
  });

  it("Superadmin and editorial privileges stay separate: a Superadmin gets no pilot editorial function", async () => {
    const sa3 = await makeStaff(w().h, w().t, "secadm.sa3", ["superadmin"]);
    expect((await pilotRoute.GET(req("GET", "/api/v2/pilot/editorial", { cookie: sa3.cookie }))).status).toBe(403);
    expect((await api.grants(sa3)).status).toBe(200);
  });

  it("operator CLI mirror: dry run changes nothing; execute revokes, ends sessions and audits as the operator; refusals for non-fictional addresses, a missing confirmation and the last Superadmin", async () => {
    const W = w();
    const victim = await makeStaff(W.h, W.t, "secadm.cli", ["editorial_owner"]);
    const base = { migratorUrl: W.t.migratorUrl, email: victim.email, role: "editorial_owner", reason: "[FICTIF] retrait opérateur", operator: "local-test-operator" };
    const dry = await revokeStaff({ ...base, execute: false });
    expect(dry).toMatchObject({ status: "dry_run", wouldRevoke: "editorial_owner", sessionsToEnd: 1 });
    expect(await grantOf(victim.userId, "editorial_owner")).not.toBeNull();
    await expect(revokeStaff({ ...base, execute: true, confirm: "autre@exemple.test" })).rejects.toBeInstanceOf(RevokeRefused);
    await expect(revokeStaff({ ...base, email: "real.person@example.com", execute: false })).rejects.toMatchObject({ code: "not_fictional" });
    await expect(revokeStaff({ ...base, role: "owner", execute: false })).rejects.toMatchObject({ code: "unknown_role" });
    const done = await revokeStaff({ ...base, execute: true, confirm: victim.email });
    expect(done).toMatchObject({ status: "revoked", role: "editorial_owner", sessionsEnded: 1 });
    expect(await revokeStaff({ ...base, execute: true, confirm: victim.email })).toMatchObject({ status: "not_granted" });
    expect((await fx<{ n: number }>(W.t, "select count(*)::int as n from auth_session where user_id = $1", [victim.userId]))[0]!.n).toBe(0);
    const a = await fx<{ actor_type: string; actor_label: string; target_id: string }>(W.t, "select actor_type, actor_label, target_id from audit_event where action = 'staff.role.revoked' and target_id = $1", [victim.userId]);
    expect(a).toEqual([{ actor_type: "operator", actor_label: "local-test-operator", target_id: victim.userId }]);
    // The only qualified Superadmins left are sa2 and sa3: revoke sa3 by CLI, then sa2 is the last and is refused.
    const qualified = await fx<{ email: string }>(W.t, "select u.email from auth_user u where u.id in (select public.teka_qualified_superadmin_ids()) order by u.email");
    for (const q of qualified.slice(1)) {
      await revokeStaff({ ...base, email: q.email, role: "superadmin", execute: true, confirm: q.email });
    }
    const last = qualified[0]!.email;
    await expect(revokeStaff({ ...base, email: last, role: "superadmin", execute: true, confirm: last })).rejects.toMatchObject({ code: "last_superadmin" });
  });
});

describe("parseAuditFilters (pure)", () => {
  it("defaults and bounds", () => {
    expect(parseAuditFilters(new URLSearchParams(""))).toEqual({ ok: true, filters: { before: null, limit: 50, actionPrefix: null, outcome: null, since: null, until: null } });
    expect(parseAuditFilters(new URLSearchParams("limit=100&action=admin.staff_role&outcome=denied&since=2026-12-01T00:00:00Z")).ok).toBe(true);
  });
});

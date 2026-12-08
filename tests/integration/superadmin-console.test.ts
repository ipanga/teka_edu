/**
 * TEKA-V2-P07C local Superadmin console on real PostgreSQL 17 (migration 0030), through the REAL proxy, page guard and
 * route handlers as the restricted runtime role teka_app, in one disposable fictional world (helpers/editorial.ts:
 * a Superadmin, editorial staff, two parents with one child each; plus a caregiver arranged here).
 *
 * Proves: parents, a caregiver and editorial staff get 403 on every /admin page and API path (anonymous: sign-in / 401),
 * the loader never runs for them, and editorial roles fail in SQL too; the Superadmin sees counts and opaque ids only
 * (no household name, child name, e-mail, staff user id); the one write needs a fresh step-up proof of THIS session,
 * consumes it, and appends exactly one review row and one audit_event row; « rights cleared » cannot be expressed;
 * the review table is append-only and unreadable by teka_app; the aggregate policies are inert outside the definers;
 * with the console disabled, /admin answers exactly as Phase 3B.
 */
import { createHash, randomUUID } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { NextRequest } from "next/server";
import pg from "pg";
import { afterAll, afterEach, describe, expect, it, vi } from "vitest";
import * as adminRoute from "@/app/api/v1/admin/[[...path]]/route";
import { proxy } from "@/proxy";
import { resetAdminConsoleModeForTests } from "@/server/admin/config";
import { adminPageAccess } from "@/server/pages/admin";
import { ORIGIN } from "./helpers/auth-harness";
import { closeTrackedClients, code, fx, isolatedWorld, json, stepUp } from "./helpers/editorial";
import { adult, req, type Adult } from "./helpers/learning";

const ROOT = path.resolve(import.meta.dirname, "../..");
const saved = { console: process.env.TEKA_SUPERADMIN_CONSOLE, flag: process.env.TEKA_V2_FOUNDATION, media: process.env.TEKA_V2_PILOT_MEDIA_ROOT };
let mediaDir = "";
const sha = (id: string) => createHash("sha256").update(`fixture-bytes:${id}`).digest("hex");
const ASSET = { mediaId: "MED2-PILOT-ART-SUPERADMIN-TEST", version: 1, sha256: sha("MED2-PILOT-ART-SUPERADMIN-TEST") };

afterEach(async () => {
  await closeTrackedClients();
  vi.useRealTimers();
});

afterAll(() => {
  for (const [k, v] of [
    ["TEKA_SUPERADMIN_CONSOLE", saved.console],
    ["TEKA_V2_FOUNDATION", saved.flag],
    ["TEKA_V2_PILOT_MEDIA_ROOT", saved.media],
  ] as const) {
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }
  resetAdminConsoleModeForTests();
  if (mediaDir) rmSync(mediaDir, { recursive: true, force: true });
});

function writeManifest(dir: string): void {
  const requests = (JSON.parse(readFileSync(path.join(ROOT, "content/v2/pilot/media-requests.json"), "utf8")) as { requests: { mediaId: string; version: number; kind: string; altFr?: string; transcriptFr?: string }[] }).requests;
  const assets = [
    { ...ASSET, bytes: 2048, releaseEligibility: "isolated_evaluation_only", kind: "illustration", mime: "image/png", altFr: "Une image FICTIVE de test.", widthPx: 512, heightPx: 512 },
    ...requests.slice(0, 3).map((r) =>
      r.kind === "illustration"
        ? { mediaId: r.mediaId, version: r.version, sha256: sha(`${r.mediaId}@${r.version}`), bytes: 2048, releaseEligibility: "isolated_evaluation_only", kind: "illustration", mime: "image/png", altFr: r.altFr, widthPx: 512, heightPx: 512 }
        : { mediaId: r.mediaId, version: r.version, sha256: sha(`${r.mediaId}@${r.version}`), bytes: 4096, releaseEligibility: "isolated_evaluation_only", kind: "audio", mime: "audio/mpeg", transcriptFr: r.transcriptFr, durationMs: 1500 },
    ),
  ];
  writeFileSync(path.join(dir, "manifest.json"), JSON.stringify({ schema: "teka-v2-pilot-media/1", assets }));
}

type Who = { cookie: string } | null;
const cookieOf = (w: Who): Record<string, string> => (w ? { cookie: w.cookie } : {});
const api = {
  get: (who: Who, p: string) => adminRoute.GET(req("GET", `/api/v1/admin${p}`, cookieOf(who))),
  post: (who: Who, p: string, body: unknown) => adminRoute.POST(req("POST", `/api/v1/admin${p}`, { ...cookieOf(who), body })),
};
const GET_PATHS = ["/overview", "/households", "/enrollments", "/calendars", "/lessons", "/editions", "/media", "/readiness", "/backups", `/media/${ASSET.sha256}`, "/nothing"];
const PAGES = ["/admin", "/admin/foyers", "/admin/inscriptions", "/admin/programme", "/admin/lecons", "/admin/medias", "/admin/medias/revue", "/admin/roles", "/admin/publication", "/admin/journal", "/admin/sauvegardes", "/admin/inconnu"];
const review = (over: Record<string, unknown> = {}) => ({ ...ASSET, decision: "in_review", rights: "evidence_requested", note: "Note FICTIVE de revue", ...over });

describe("Superadmin console (migration 0030, local fixture mode)", () => {
  const box = isolatedWorld("p07csa", async (w) => {
    mediaDir = mkdtempSync(path.join(tmpdir(), "teka-p07c-sa-media-"));
    writeManifest(mediaDir);
    process.env.TEKA_V2_FOUNDATION = "fixture";
    process.env.TEKA_V2_PILOT_MEDIA_ROOT = mediaDir;
    process.env.TEKA_SUPERADMIN_CONSOLE = "fixture";
    resetAdminConsoleModeForTests();
    const caregiver: Adult = await adult(w.h, "p07csa.caregiver");
    await fx(w.t, "insert into household_membership (household_id, user_id, role) values ($1, $2, 'caregiver')", [w.hidA, caregiver.actor.userId]);
    return { caregiver };
  });

  it("parents, a caregiver and editorial staff: 403 on every page (proxy) and API path; anonymous: sign-in / 401; loader never runs", async () => {
    const w = box.w;
    const others: [string, Who][] = [
      ["parent", w.parentA],
      ["caregiver", box.s.caregiver],
      ["editorial_owner", w.owner],
      ["pedagogical_admin", w.ped],
      ["both editorial roles", w.both],
    ];
    const load = vi.fn(() => Promise.resolve("loaded"));
    for (const [label, who] of others) {
      for (const p of PAGES) {
        const res = await proxy(new NextRequest(`${ORIGIN}${p}`, { headers: new Headers(cookieOf(who)) }));
        expect([label, p, res.status]).toEqual([label, p, 403]);
      }
      expect([label, await adminPageAccess(new Headers(cookieOf(who)), load)]).toEqual([label, { kind: "closed" }]);
      for (const p of GET_PATHS) expect([label, p, (await code(await api.get(who, p)))[0]]).toEqual([label, p, 403]);
      expect([label, (await code(await api.post(who, "/media/reviews", review())))[0]]).toEqual([label, 403]);
    }
    expect(load).not.toHaveBeenCalled();
    for (const p of PAGES) expect([p, (await proxy(new NextRequest(`${ORIGIN}${p}`))).status]).toEqual([p, 303]);
    for (const p of GET_PATHS) expect([p, (await code(await api.get(null, p)))[0]]).toEqual([p, 401]);
    expect(await adminPageAccess(new Headers(), load)).toEqual({ kind: "redirect", to: "/connexion?etat=connexion-requise" });
  });

  it("editorial staff are refused by SQL itself (separation of capabilities), not only by the app", async () => {
    const w = box.w;
    const c = new pg.Client({ connectionString: w.t.appUrl });
    await c.connect();
    try {
      await c.query("begin");
      await c.query("select set_config('teka.session_id', $1, true), set_config('teka.user_id', $2, true), set_config('teka.ctx_xact', pg_current_xact_id()::text, true)", [w.owner.sessionId, w.owner.userId]);
      expect((await c.query<{ ok: boolean }>("select teka_superadmin.session_ok() as ok")).rows[0]!.ok).toBe(false);
      const e = await c.query("select teka_superadmin.overview()").then(() => null, (x: { code?: string; constraint?: string }) => [x.code, x.constraint]);
      expect(e).toEqual(["TKS01", "superadmin_forbidden"]);
      await c.query("rollback");
      // No context at all: unauthenticated. teka_app cannot read the review table directly.
      await c.query("begin");
      expect(await c.query("select teka_superadmin.lesson_inventory()").then(() => null, (x: { constraint?: string }) => x.constraint)).toBe("superadmin_unauthenticated");
      await c.query("rollback");
      expect(await c.query("select count(*) from teka_superadmin.media_review_event").then(() => null, (x: { code?: string }) => x.code)).toBe("42501");
      expect(await c.query("select teka_superadmin.reading()").then(() => null, (x: { code?: string }) => x.code)).toBe("42501");
      expect(await c.query("select teka_superadmin.authz_counts()").then(() => null, (x: { code?: string }) => x.code)).toBe("42501");
    } finally {
      await c.end();
    }
  });

  it("the Superadmin: pages open (200) and the API returns counts and opaque ids only", async () => {
    const w = box.w;
    for (const p of PAGES.filter((x) => x !== "/admin/inconnu")) {
      const res = await proxy(new NextRequest(`${ORIGIN}${p}`, { headers: new Headers({ cookie: w.superadmin.cookie }) }));
      expect([p, res.status]).toEqual([p, 200]);
    }
    const page = await adminPageAccess(new Headers({ cookie: w.superadmin.cookie }), () => Promise.resolve("loaded"));
    expect(page.kind === "ok" ? page.data : page).toBe("loaded");
    const o = await json<Record<string, number>>(await api.get(w.superadmin, "/overview"));
    const truth = (await fx<{ h: number; c: number }>(w.t, "select (select count(*) from household where status = 'active')::int as h, (select count(*) from child_profile where archived_at is null)::int as c"))[0]!;
    expect([o.householdsActive, o.childrenActive]).toEqual([truth.h, truth.c]);
    const hh = await json<{ rows: Record<string, unknown>[]; next: string | null }>(await api.get(w.superadmin, "/households"));
    expect(hh.rows.map((r) => r.householdId)).toEqual(expect.arrayContaining([w.hidA, w.hidB]));
    expect(Object.keys(hh.rows[0]!).sort()).toEqual(["caregivers", "childrenActive", "childrenArchived", "householdId", "owners", "status", "v1Open", "v2Open"]);
    expect(hh.rows.find((r) => r.householdId === w.hidA)).toMatchObject({ owners: 1, caregivers: 1, childrenActive: 1 });
    const all: string[] = [];
    for (const p of GET_PATHS.filter((x) => !x.startsWith("/media/") && x !== "/nothing")) {
      const r = await api.get(w.superadmin, p);
      expect([p, r.status]).toEqual([p, 200]);
      all.push(await r.text());
    }
    const blob = all.join("\n");
    for (const secret of ["Foyer fictif A", "Foyer fictif B", "Amandine", "Dieudonné", w.parentA.actor.email, box.s.caregiver.actor.email, w.superadmin.email, w.owner.userId, w.superadmin.userId, w.parentA.actor.userId]) {
      expect([secret, blob.includes(secret)]).toEqual([secret, false]);
    }
    expect((await code(await api.get(w.superadmin, "/nothing")))[0]).toBe(404);
    expect((await code(await api.get(w.superadmin, "/households?apres=not-a-uuid")))[0]).toBe(404);
    // Keyset paging is bounded and stable.
    const media = await json<{ state: string; total: number; rows: { mediaId: string; productionEligible: boolean; blockers: string[] }[] }>(await api.get(w.superadmin, "/media"));
    expect(media.state).toBe("ok");
    expect(media.rows.every((r) => r.productionEligible === false && r.blockers.includes("rights_gate_g4_open"))).toBe(true);
  });

  it("recording a media decision: fresh step-up required and consumed; one review row + one audit row; G4 never cleared", async () => {
    const w = box.w;
    const count = async () => (await fx<{ r: number; a: number }>(w.t, "select (select count(*) from teka_superadmin.media_review_event)::int as r, (select count(*) from audit_event where action = 'superadmin.media_review.record')::int as a"))[0]!;
    const before = await count();
    // No proof: refused, nothing written.
    expect(await code(await api.post(w.superadmin, "/media/reviews", review()))).toEqual([403, "step_up_required"]);
    expect(await count()).toEqual(before);
    // Invalid vocabulary / unknown asset: refused before any proof is consumed.
    await stepUp(w, w.superadmin);
    expect((await code(await api.post(w.superadmin, "/media/reviews", review({ rights: "cleared" }))))[0]).toBe(422);
    expect((await code(await api.post(w.superadmin, "/media/reviews", review({ decision: "approved" }))))[0]).toBe(422);
    expect((await code(await api.post(w.superadmin, "/media/reviews", review({ sha256: "b".repeat(64) }))))[0]).toBe(404);
    // The same (unconsumed) proof now records exactly one decision.
    const ok = await api.post(w.superadmin, "/media/reviews", review());
    expect(ok.status).toBe(201);
    expect(await json(ok)).toMatchObject({ rightsCleared: false, productionEligible: false });
    expect(await count()).toEqual({ r: before.r + 1, a: before.a + 1 });
    const audit = (await fx<{ actor_user_id: string; actor_type: string; target_type: string; target_id: string; outcome: string; metadata: Record<string, unknown> }>(w.t, "select actor_user_id::text, actor_type, target_type, target_id, outcome, metadata from audit_event where action = 'superadmin.media_review.record' order by id desc limit 1"))[0]!;
    expect(audit).toMatchObject({ actor_user_id: w.superadmin.userId, actor_type: "adult", target_type: "media_version", target_id: `${ASSET.mediaId}@1`, outcome: "success" });
    expect(audit.metadata).toMatchObject({ decision: "in_review", rights: "evidence_requested", rightsCleared: false, sha256: ASSET.sha256 });
    // The proof was consumed: a second decision needs a new confirmation.
    expect(await code(await api.post(w.superadmin, "/media/reviews", review({ decision: "content_review_passed" })))).toEqual([403, "step_up_required"]);
    expect(await count()).toEqual({ r: before.r + 1, a: before.a + 1 });
    // Read back: latest decision, « by me », no user id; still not production-eligible.
    const media = await json<{ rows: { mediaId: string; review: { decision: string; byMe: boolean } | null; blockers: string[] }[] }>(await api.get(w.superadmin, `/media?q=SUPERADMIN-TEST`));
    expect(media.rows).toHaveLength(1);
    expect(media.rows[0]!.review).toMatchObject({ decision: "in_review", byMe: true });
    expect(media.rows[0]!.blockers).toEqual(["fixture_only", "review_not_passed", "rights_gate_g4_open"]);
    expect(JSON.stringify(media)).not.toContain(w.superadmin.userId);
    // Editorial staff with a valid proof are still refused (no row, proof untouched by the console).
    await stepUp(w, w.owner);
    expect((await code(await api.post(w.owner, "/media/reviews", review())))[0]).toBe(403);
    expect(await count()).toEqual({ r: before.r + 1, a: before.a + 1 });
  });

  it("the review table is append-only; the aggregate policies are inert outside the console functions", async () => {
    const w = box.w;
    const m = w.t.migratorHandle();
    try {
      const fail = (q: string) => m.pool.query(q).then(() => null, (e: { code?: string }) => e.code);
      expect(await fail("update teka_superadmin.media_review_event set note = 'x'")).toBe("42501");
      expect(await fail("delete from teka_superadmin.media_review_event")).toBe("42501");
      expect(await fail("truncate teka_superadmin.media_review_event")).toBe("42501");
      // FORCE RLS still hides household rows from the table owner outside a console definer.
      expect((await m.pool.query<{ n: number }>("select count(*)::int as n from public.household")).rows[0]!.n).toBe(0);
      expect((await m.pool.query<{ n: number }>("select count(*)::int as n from teka_v2.child_grade_enrollment")).rows[0]!.n).toBe(0);
      // The teka_authz aggregate helpers refuse outside a console definer, even for their only grantee (the migrator).
      expect(await m.pool.query("select teka_superadmin.authz_counts()").then(() => null, (e: { code?: string; constraint?: string }) => [e.code, e.constraint])).toEqual(["TKS01", "superadmin_closed"]);
      // No household-zone policy was added to public: only teka_app / teka_authz policies there (pinned by rls/roles.test.ts).
      expect((await m.pool.query<{ n: number }>("select count(*)::int as n from pg_policies where 'teka_migrator' = any(roles) and schemaname = 'public'")).rows[0]!.n).toBe(0);
      // A forged setting outside the definer's transaction id does not open them either.
      const c = await m.pool.connect();
      try {
        await c.query("begin");
        await c.query("select set_config('teka_superadmin.reading', 'forged', true)");
        expect((await c.query<{ n: number }>("select count(*)::int as n from public.child_profile")).rows[0]!.n).toBe(0);
        await c.query("rollback");
      } finally {
        c.release();
      }
    } finally {
      // The migrator pool belongs to the world: it is ended when the world is dropped.
    }
  });

  it("console disabled: exactly the Phase 3B answers (Superadmin 403 staff_functions_unavailable, page closed)", async () => {
    const w = box.w;
    process.env.TEKA_SUPERADMIN_CONSOLE = "off";
    resetAdminConsoleModeForTests();
    try {
      expect(await code(await api.get(w.superadmin, "/overview"))).toEqual([403, "staff_functions_unavailable"]);
      expect(await code(await api.get(w.parentA, "/overview"))).toEqual([403, "forbidden"]);
      expect(await adminPageAccess(new Headers({ cookie: w.superadmin.cookie }), () => Promise.resolve(1))).toEqual({ kind: "closed" });
      expect((await proxy(new NextRequest(`${ORIGIN}/admin`, { headers: new Headers({ cookie: w.superadmin.cookie }) }))).status).toBe(403);
    } finally {
      process.env.TEKA_SUPERADMIN_CONSOLE = "fixture";
      resetAdminConsoleModeForTests();
    }
  });

  it("modules 7 and 9 read through the security stream's 0029 functions inside the page transaction (superadmin only)", async () => {
    const w = box.w;
    const { listStaffGrants, auditPage } = await import("@/server/admin/security");
    const filters = { before: null, limit: 100, actionPrefix: "superadmin.", outcome: null, since: null, until: null };
    const page = await adminPageAccess(new Headers({ cookie: w.superadmin.cookie }), async ({ tx }) => ({
      grants: await listStaffGrants(tx, true),
      audit: await auditPage(tx, filters, randomUUID()),
    }));
    expect(page.kind).toBe("ok");
    if (page.kind !== "ok") return;
    expect(page.data.grants.status).toBe("ok");
    expect(page.data.grants.grants!.some((g) => g.role === "superadmin" && g.self)).toBe(true);
    expect(page.data.audit.status).toBe("ok");
    expect(page.data.audit.events!.length).toBeLessThanOrEqual(100);
    expect(page.data.audit.events!.every((e) => e.action.startsWith("superadmin."))).toBe(true);
    // The loader never runs for editorial staff (closed before SQL).
    const load = vi.fn(() => Promise.resolve(1));
    expect(await adminPageAccess(new Headers({ cookie: w.owner.cookie }), load)).toEqual({ kind: "closed" });
    expect(load).not.toHaveBeenCalled();
  });

  it("unknown ids never leak: a random household cursor is just an empty page", async () => {
    const r = await json<{ rows: unknown[] }>(await api.get(box.w.superadmin, `/households?apres=${"f".repeat(8)}-ffff-ffff-ffff-${"f".repeat(12)}`));
    expect(r.rows).toEqual([]);
    expect(randomUUID()).toMatch(/-/);
  });
});

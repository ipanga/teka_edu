/**
 * Phase 07-C security stream: the Superadmin security API (staff-role revocation, restricted audit read, staff grant
 * list). Server-only. The Superadmin UI (another stream) calls exactly these routes; contract in
 * docs/v2-phase07c/security/README.md.
 *
 * Authority (PostgreSQL decides; nothing here is a source of truth):
 *   - the API exists only when adminSecurityConfigured() (local fixture configuration: TEKA_V2_FOUNDATION=fixture,
 *     TEKA_ENV test/ci, a disposable database name; never production) AND the SQL database class is
 *     'fictional_fixture'; otherwise the generic 404, before any identity work for the first condition;
 *   - then the EXISTING actor path: withActor (Better Auth session, MFA staff session, request context, exact Origin
 *     and JSON for the POST, strict bounded body), the optional expected-actor header binding;
 *   - then the migration 0029 SECURITY DEFINER functions, which re-derive the actor from the validated request context
 *     and require an unrevoked 'superadmin' grant, a password_totp staff session (8 h / 30 min) and, for the
 *     revocation, a fresh password_totp step-up proof consumed in SQL (POST /api/v1/account/step-up first). They
 *     never give an editorial capability, and editorial roles give nothing here.
 * The answers carry no secret. Refusals of an authenticated adult are audited by SQL (outcome 'denied').
 */
import { sql } from "drizzle-orm";
import { z } from "zod";
import type { ContextTx } from "../db/context";
import { actorBindingRefusal } from "../editorial/routes";
import { purposeClass } from "../editorial/service";
import { json, problem } from "../http/problem";
import { withActor } from "../http/route";
import { canUseV2Foundations } from "../v2/feature";
import type { FieldError } from "@/shared/contracts/problem";
import { safeText } from "@/shared/contracts/v2/common";

export const ADMIN_SECURITY_BASE = "/api/v1/admin/security";
export const ADMIN_AUDIT_MAX_PAGE = 100;
export const ADMIN_AUDIT_DEFAULT_PAGE = 50;
/** Revocation attempts per Superadmin per 10 minutes (counted before the request transaction). */
export const ADMIN_REVOKE_LIMIT = { windowSeconds: 10 * 60, max: 10 };
/** Reads (granted or denied: each writes an audit row) per adult; bounds denial-row flooding (07-C fresh review M2). */
export const ADMIN_READ_LIMIT = { windowSeconds: 10 * 60, max: 120 };

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export const staffRevocationBody = z.strictObject({ reason: safeText(300) });
export type StaffRevocationBody = z.output<typeof staffRevocationBody>;

/** Pure configuration gate (SQL still decides): the local fixture configuration only, never production. */
export function adminSecurityConfigured(): boolean {
  return canUseV2Foundations();
}

export type StaffGrantView = {
  grantId: string;
  userId: string;
  email: string;
  role: "superadmin" | "pedagogical_admin" | "editorial_owner";
  grantedAt: string;
  grantedBy: string;
  reason: string;
  revokedAt: string | null;
  revokedBy: string | null;
  revokeReason: string | null;
  accountStatus: string;
  mfaEnrolled: boolean;
  self: boolean;
};

export type AuditEventView = {
  id: string;
  occurredAt: string;
  actorType: "adult" | "operator" | "system";
  actorUserId: string | null;
  actorLabel: string | null;
  action: string;
  targetType: string | null;
  targetId: string | null;
  outcome: "success" | "denied" | "failure";
  reason: string | null;
  requestId: string | null;
  metadata: unknown;
};

export type AuditFilters = { before: string | null; limit: number; actionPrefix: string | null; outcome: "success" | "denied" | "failure" | null; since: string | null; until: string | null };

// Offsets within PostgreSQL's ±15:59 (07-C fresh review M1: +20:00 parsed in JS, 22009 at the cast → 500).
const ISO_INSTANT = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d{1,6})?)?(Z|[+-](0\d|1[0-5]):[0-5]\d)$/;

/** The audit page query (?before=&limit=&action=&outcome=&since=&until=); unknown parameters are refused. */
export function parseAuditFilters(q: URLSearchParams): { ok: true; filters: AuditFilters } | { ok: false; errors: FieldError[] } {
  const errors: FieldError[] = [];
  const allowed = new Set(["before", "limit", "action", "outcome", "since", "until"]);
  for (const k of new Set(q.keys())) {
    if (!allowed.has(k)) errors.push({ field: k, code: "unknown_field" });
    else if (q.getAll(k).length > 1) errors.push({ field: k, code: "repeated" });
  }
  const before = q.get("before");
  if (before !== null && !/^[1-9][0-9]{0,17}$/.test(before)) errors.push({ field: "before", code: "invalid" });
  const limitRaw = q.get("limit");
  const limit = limitRaw === null ? ADMIN_AUDIT_DEFAULT_PAGE : /^[0-9]{1,3}$/.test(limitRaw) ? Number(limitRaw) : NaN;
  if (!(limit >= 1 && limit <= ADMIN_AUDIT_MAX_PAGE)) errors.push({ field: "limit", code: "invalid" });
  const action = q.get("action");
  if (action !== null && !/^[a-z][a-z_.]{0,79}$/.test(action)) errors.push({ field: "action", code: "invalid" });
  const outcome = q.get("outcome");
  if (outcome !== null && !["success", "denied", "failure"].includes(outcome)) errors.push({ field: "outcome", code: "invalid" });
  const since = q.get("since");
  const until = q.get("until");
  for (const [field, v] of [
    ["since", since],
    ["until", until],
  ] as const) {
    // Years 2000-2999 only: a value JavaScript accepts but PostgreSQL refuses must never reach the cast (review M2).
    if (v !== null && (!ISO_INSTANT.test(v) || !/^2\d{3}-/.test(v) || Number.isNaN(Date.parse(v)))) errors.push({ field, code: "invalid" });
  }
  if (errors.length === 0 && since !== null && until !== null && Date.parse(until) <= Date.parse(since)) errors.push({ field: "until", code: "not_after_since" });
  if (errors.length) return { ok: false, errors };
  return { ok: true, filters: { before, limit, actionPrefix: action, outcome: outcome as AuditFilters["outcome"], since, until } };
}

type SqlStatus = "ok" | "revoked" | "unauthenticated" | "forbidden" | "mfa_required" | "not_found" | "invalid_reason" | "invalid_filter" | "already_revoked" | "last_superadmin" | "step_up_required";

/** A refusal status of the 0029 functions -> the problem answer (null: not a refusal). */
export function adminRefusal(status: string, requestId: string): Response | null {
  switch (status) {
    case "ok":
    case "revoked":
      return null;
    case "unauthenticated":
      return problem(401, "unauthenticated", { requestId });
    case "forbidden":
      return problem(403, "forbidden", { requestId });
    case "mfa_required":
      return problem(403, "mfa_required", { requestId });
    case "not_found":
      return problem(404, "not_found", { requestId });
    case "invalid_reason":
      return problem(422, "validation_failed", { requestId, errors: [{ field: "reason", code: "invalid" }] });
    case "invalid_filter":
      return problem(400, "validation_failed", { requestId });
    case "already_revoked":
      return problem(409, "staff_grant_already_revoked", { requestId });
    case "last_superadmin":
      return problem(409, "last_superadmin", { requestId });
    case "step_up_required":
      return problem(403, "step_up_required", { requestId });
    default:
      return problem(500, "internal_error", { requestId });
  }
}

type PgError = { code?: string; constraint?: string };
function pgError(e: unknown): PgError | null {
  for (let cur: unknown = e, depth = 0; cur && typeof cur === "object" && depth < 5; cur = (cur as { cause?: unknown }).cause, depth++) {
    const c = cur as PgError;
    if (typeof c.code === "string" && /^[0-9A-Z]{5}$/.test(c.code)) return c;
  }
  return null;
}

/** withActor `abort` (the request transaction has rolled back): a lost race is a conflict, never a 500 with SQL text. */
export function adminSecurityAbort(e: unknown, requestId: string): Response | null {
  const pg = pgError(e);
  if (!pg) return null;
  // Two Superadmins revoking each other at the same instant: PostgreSQL aborts one (deadlock); nothing of it was kept.
  if (pg.code === "40P01" || pg.code === "40001") return problem(409, "version_conflict", { requestId });
  // The 0008 qualification trigger (backstop of the SQL pre-check).
  if (pg.code === "23514" && pg.constraint === "last_superadmin") return problem(409, "last_superadmin", { requestId });
  // A filter instant PostgreSQL refuses at the cast (out of range / bad format): the caller's input, never a 500.
  return null;
}

/** The audit route only: a filter instant PostgreSQL refuses at the cast (22007 format, 22008 range, 22009 zone) is the
 * caller's input → 400. Other data exceptions stay 500s (07-C fresh review of fixes, m-4). */
export function adminAuditAbort(e: unknown, requestId: string): Response | null {
  const pg = pgError(e);
  if (pg && (pg.code === "22007" || pg.code === "22008" || pg.code === "22009")) return problem(400, "validation_failed", { requestId, errors: [{ field: "since/until", code: "invalid" }] });
  return adminSecurityAbort(e, requestId);
}

async function sqlCall<T>(tx: ContextTx, query: ReturnType<typeof sql>): Promise<T & { status: SqlStatus }> {
  const r = await tx.execute<{ r: T & { status: SqlStatus } }>(query);
  return r.rows[0]!.r;
}

export async function listStaffGrants(tx: ContextTx, includeRevoked: boolean): Promise<{ status: SqlStatus; grants?: StaffGrantView[] }> {
  return sqlCall<{ grants?: StaffGrantView[] }>(tx, sql`select public.teka_admin_staff_grants(${includeRevoked}) as r`);
}

export type RevocationResult = { status: SqlStatus; grantId?: string; userId?: string; role?: string; revokedAt?: string; sessionsEnded?: number; self?: boolean };

export async function revokeStaffGrant(tx: ContextTx, grantId: string, reason: string, requestId: string): Promise<RevocationResult> {
  return sqlCall<RevocationResult>(tx, sql`select public.teka_admin_revoke_staff_grant(${grantId}::uuid, ${reason}, ${requestId}) as r`);
}

export async function auditPage(tx: ContextTx, f: AuditFilters, requestId: string): Promise<{ status: SqlStatus; events?: AuditEventView[]; nextBefore?: string | null }> {
  return sqlCall<{ events?: AuditEventView[]; nextBefore?: string | null }>(
    tx,
    sql`select public.teka_admin_audit_page(${f.before}::bigint, ${f.limit}::integer, ${f.actionPrefix}::text, ${f.outcome}::text,
                                            ${f.since}::timestamptz, ${f.until}::timestamptz, ${requestId}) as r`,
  );
}

/* ------------------------------------------------------------------ HTTP handlers */

type Run = (tx: ContextTx, requestId: string, body: unknown) => Promise<Response>;

async function guarded(req: Request, run: Run, opts: { body?: z.ZodType; mutating?: boolean; limit?: { key: (u: string) => string; windowSeconds: number; max: number }; abort?: typeof adminSecurityAbort } = {}): Promise<Response> {
  if (!adminSecurityConfigured()) return problem(404, "not_found");
  return withActor(
    req,
    async (actor, ctx) => {
      if ((await purposeClass(ctx.tx)) !== "fictional_fixture") return problem(404, "not_found", { requestId: ctx.requestId });
      const mismatch = actorBindingRefusal(req, actor, ctx.requestId);
      if (mismatch) return mismatch;
      return run(ctx.tx, ctx.requestId, ctx.body);
    },
    { mutating: opts.mutating, body: opts.body, limit: opts.limit, abort: opts.abort ?? adminSecurityAbort },
  );
}

/** GET /api/v1/admin/security/staff-grants[?includeRevoked=1] */
export function staffGrantsHandler(req: Request): Promise<Response> {
  // Disabled: the generic 404 before any validation (review M1), like the other two routes.
  if (!adminSecurityConfigured()) return Promise.resolve(problem(404, "not_found"));
  const q = new URL(req.url).searchParams;
  const keys = [...new Set(q.keys())];
  const inc = q.get("includeRevoked");
  if (keys.some((k) => k !== "includeRevoked") || q.getAll("includeRevoked").length > 1 || (inc !== null && inc !== "0" && inc !== "1")) {
    return Promise.resolve(problem(400, "validation_failed", { errors: [{ field: "includeRevoked", code: "invalid" }] }));
  }
  return guarded(req, async (tx, requestId) => {
    const r = await listStaffGrants(tx, inc === "1");
    return adminRefusal(r.status, requestId) ?? json(200, { staffGrants: r.grants ?? [], includeRevoked: inc === "1" });
  }, { limit: { key: (u) => `teka:admin-read:${u}`, ...ADMIN_READ_LIMIT } });
}

/** POST /api/v1/admin/security/staff-grants/{grantId}/revocation { reason } (step-up first) */
export function staffRevocationHandler(req: Request, grantId: string): Promise<Response> {
  if (!UUID_RE.test(grantId)) return Promise.resolve(problem(404, "not_found"));
  return guarded(
    req,
    async (tx, requestId, body) => {
      const r = await revokeStaffGrant(tx, grantId, (body as StaffRevocationBody).reason, requestId);
      return (
        adminRefusal(r.status, requestId) ??
        json(200, { status: "revoked", grantId: r.grantId, userId: r.userId, role: r.role, revokedAt: r.revokedAt, sessionsEnded: r.sessionsEnded, self: r.self })
      );
    },
    { mutating: true, body: staffRevocationBody, limit: { key: (u) => `teka:admin-revoke:${u}`, ...ADMIN_REVOKE_LIMIT } },
  );
}

/** GET /api/v1/admin/security/audit?before=&limit=&action=&outcome=&since=&until= */
export function auditHandler(req: Request): Promise<Response> {
  const parsed = parseAuditFilters(new URL(req.url).searchParams);
  if (!parsed.ok) return Promise.resolve(adminSecurityConfigured() ? problem(400, "validation_failed", { errors: parsed.errors }) : problem(404, "not_found"));
  return guarded(req, async (tx, requestId) => {
    const r = await auditPage(tx, parsed.filters, requestId);
    return adminRefusal(r.status, requestId) ?? json(200, { events: r.events ?? [], nextBefore: r.nextBefore ?? null, filters: parsed.filters });
  }, { limit: { key: (u) => `teka:admin-read:${u}`, ...ADMIN_READ_LIMIT }, abort: adminAuditAbort });
}

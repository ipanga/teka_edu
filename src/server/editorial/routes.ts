/**
 * Phase 3D.2 /api/v1/editorial/* router.
 *
 * DISABLED (default; the canonical D app): every method answers exactly as the reserved staff
 * area of Phase 3B (staffApiHandler("pedagogie")): 401 / 403 mfa_required / 403
 * staff_functions_unavailable / 403 forbidden. Nothing below is reachable.
 *
 * FIXTURE (TEKA_ENV test/ci + strictly disposable database, config.ts), and since Phase 3E
 * CANONICAL_REHEARSAL (same environment rule) and CANONICAL_LOCAL (TEKA_ENV local, teka_dev, explicit
 * confirmation): the real routes, each one through withActor (session, assurance, context,
 * same-origin JSON for mutations, Idempotency-Key, strict body, no-store, problem+json), then:
 *   1. the SQL database class (purposeClass, migration 0022) re-read for THIS request must be the
 *      one of the mode (fictional_fixture / canonical_rehearsal / canonical_local); anything else,
 *      including a closed, copied or re-purposed database, = the disabled answers. That class is the
 *      request's execution scope (never a client field);
 *   2. the adult's editorial roles validated by SQL on its fresh clock (none = 403 forbidden:
 *      parent, caregiver, household owner, Superadmin);
 *   3. Phase 3D.3 (Root finding D3-REPLAY-AFTER-ACCOUNT-SWITCH): when the request names the adult
 *      it was prepared for (EDITORIAL_ACTOR_HEADER, sent by every /pedagogie form), that adult must
 *      be exactly the actor PostgreSQL has just validated for this request; otherwise 409
 *      editorial_actor_mismatch, before the action, its idempotency record or any write. The
 *      header can only refuse: it never selects the actor, a role or a scope. Without the header
 *      (direct API callers) nothing changes;
 *   4. the capability pre-check of the action (policy.ts), then the service, whose SQL function
 *      re-derives everything on its own.
 *
 *   GET  /editorial/me                                    roles of this request
 *   GET  /editorial/packages                              monthly packages + latest revision
 *   POST /editorial/packages                              create a month (pedagogical admin)
 *   GET  /editorial/packages/{packageId}                  revisions of a package
 *   POST /editorial/packages/{packageId}/revisions        import a new immutable revision
 *   GET  /editorial/revisions/{revisionId}                manifest, state, gates, findings, assets, decision, lessons
 *   GET  /editorial/revisions/{revisionId}/lessons/{level}/{date}
 *   POST /editorial/revisions/{revisionId}/transitions    submit / request changes / ready for owner
 *   POST /editorial/revisions/{revisionId}/findings
 *   POST /editorial/revisions/{revisionId}/gates          human declaration (pedagogical / linguistic / media)
 *   POST /editorial/revisions/{revisionId}/presentations  the decision view (editorial owner)
 *   POST /editorial/presentations/{presentationId}/decision   the owner's decision (fresh proof)
 *   POST /editorial/revisions/{revisionId}/visibility     hidden acceptance -> family app (fresh proof)
 *   POST /editorial/revisions/{revisionId}/withdrawals    safety withdrawal (fresh proof)
 *   POST /editorial/revisions/{revisionId}/restorations   owner restore (fresh proof)
 *   POST /editorial/findings/{findingId}/resolution
 *   GET  /editorial/media/{mediaSha256}                   preview bytes (no-store, nosniff)
 */
import type { z } from "zod";
import type { Actor } from "../actor/actor";
import { decideEditorialAction, decideStaffArea, type EditorialAction } from "../authz/policy";
import { json, problem } from "../http/problem";
import { withActor } from "../http/route";
import { staffApiHandler } from "../http/staff-api";
import { normalizeUuid } from "../services/ids";
import { editorialMode, expectedPurposeClass } from "./config";
import { editorialAbort } from "./errors";
import * as svc from "./service";
import {
  createPackageBody,
  decisionBody,
  EDITORIAL_MAX_BODY_BYTES,
  findingBody,
  gateBody,
  IMPORT_MAX_BODY_BYTES,
  importRevisionBody,
  presentationBody,
  resolutionBody,
  restorationBody,
  reviewedGateBody,
  transitionBody,
  visibilityBody,
  withdrawalBody,
} from "@/shared/contracts/editorial";
import { EDITORIAL_ACTOR_HEADER, EDITORIAL_ACTOR_PATTERN } from "@/shared/contracts/editorial-ui";
import { isLearningDay } from "@/shared/contracts/learning-dates";
import type { ExecutionScope } from "@/shared/contracts/provenance";

type Params = Record<string, string>;
type Def = {
  method: "GET" | "POST";
  pattern: RegExp;
  names: string[];
  action: EditorialAction;
  body?: z.ZodType;
  /** A strict body that depends on the execution scope the MODE requires (never on the request). */
  bodyFor?: (scope: ExecutionScope) => z.ZodType;
  maxBodyBytes?: number;
  run: (c: svc.EditorialCtx, p: Params, body: unknown) => Promise<Response>;
};

const UUID = "([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})";
const PKG = "(TK-PKG-[0-9]{4}-(?:0[1-9]|1[0-2])(?:-[A-Z0-9]+)*)";
const route = (method: Def["method"], path: string, names: string[], action: EditorialAction, run: Def["run"], extra: Partial<Def> = {}): Def => ({
  method,
  pattern: new RegExp(`^${path}$`),
  names,
  action,
  run,
  ...extra,
});

const notFound = (c: svc.EditorialCtx) => problem(404, "not_found", { requestId: c.requestId });
const found = (c: svc.EditorialCtx, v: unknown) => (v === null ? notFound(c) : json(200, v));

const ROUTES: Def[] = [
  route("GET", "/me", [], "editorial:read", async (c) =>
    json(200, {
      roles: await svc.editorialRoles(c.tx),
      mode: c.scope === "fictional_fixture" ? "fixture" : c.scope,
      executionScope: c.scope,
      contentOrigin: c.scope === "fictional_fixture" ? "fictional_fixture" : "canonical",
    }),
  ),
  route("GET", "/packages", [], "editorial:read", async (c) => json(200, { packages: await svc.listPackages(c.tx) })),
  route("POST", "/packages", [], "editorial:create_package", (c, _p, b) => svc.createPackage(c, b as z.infer<typeof createPackageBody>), { body: createPackageBody }),
  route("GET", `/packages/${PKG}`, ["packageId"], "editorial:read", async (c, p) => found(c, await svc.getPackage(c.tx, p.packageId!))),
  route(
    "POST",
    `/packages/${PKG}/revisions`,
    ["packageId"],
    "editorial:import",
    async (c, p, b) => {
      const out = await svc.importRevision(c, p.packageId!, b as z.infer<typeof importRevisionBody>);
      return out.kind === "invalid" ? problem(422, "import_invalid", { requestId: c.requestId, errors: out.errors }) : out.response;
    },
    { body: importRevisionBody, maxBodyBytes: IMPORT_MAX_BODY_BYTES },
  ),
  route("GET", `/revisions/${UUID}`, ["revisionId"], "editorial:read", async (c, p) => found(c, await svc.getRevision(c.tx, p.revisionId!))),
  route("GET", `/revisions/${UUID}/lessons/(PS|GS)/([0-9]{4}-[0-9]{2}-[0-9]{2})`, ["revisionId", "level", "date"], "editorial:read", async (c, p) =>
    found(c, await svc.getLesson(c.tx, p.revisionId!, p.level!, p.date!)),
  ),
  route(
    "POST",
    `/revisions/${UUID}/transitions`,
    ["revisionId"],
    "editorial:request_changes",
    (c, p, b) => svc.transition(c, p.revisionId!, b as z.infer<typeof transitionBody>),
    { body: transitionBody },
  ),
  route("POST", `/revisions/${UUID}/findings`, ["revisionId"], "editorial:finding", (c, p, b) => svc.recordFinding(c, p.revisionId!, b as z.infer<typeof findingBody>), {
    body: findingBody,
  }),
  // Fixture scope: the legacy citation of external evidence. Canonical-shaped scopes: no digest field
  // at all; SQL stores and hashes the review document (Native05b gate item 4).
  route("POST", `/revisions/${UUID}/gates`, ["revisionId"], "editorial:declare_gate", (c, p, b) => svc.declareGate(c, p.revisionId!, b as z.infer<typeof gateBody> | z.infer<typeof reviewedGateBody>), {
    bodyFor: (scope) => (scope === "fictional_fixture" ? gateBody : reviewedGateBody),
  }),
  route("POST", `/revisions/${UUID}/presentations`, ["revisionId"], "editorial:present", (c, p, b) => svc.present(c, p.revisionId!, b as z.infer<typeof presentationBody>), {
    body: presentationBody,
  }),
  route(
    "POST",
    `/presentations/${UUID}/decision`,
    ["presentationId"],
    "editorial:decide",
    (c, p, b) => svc.decide(c, p.presentationId!, b as z.infer<typeof decisionBody>),
    { body: decisionBody },
  ),
  route("POST", `/revisions/${UUID}/visibility`, ["revisionId"], "editorial:make_visible", (c, p, b) => svc.makeVisible(c, p.revisionId!, b as z.infer<typeof visibilityBody>), {
    body: visibilityBody,
  }),
  route("POST", `/revisions/${UUID}/withdrawals`, ["revisionId"], "editorial:withdraw", (c, p, b) => svc.withdraw(c, p.revisionId!, b as z.infer<typeof withdrawalBody>), {
    body: withdrawalBody,
  }),
  route("POST", `/revisions/${UUID}/restorations`, ["revisionId"], "editorial:restore", (c, p, b) => svc.restore(c, p.revisionId!, b as z.infer<typeof restorationBody>), {
    body: restorationBody,
  }),
  route(
    "POST",
    `/findings/${UUID}/resolution`,
    ["findingId"],
    "editorial:finding",
    (c, p, b) => svc.resolveFinding(c, p.findingId!, b as z.infer<typeof resolutionBody>),
    { body: resolutionBody },
  ),
  route("GET", "/media/([0-9a-f]{64})", ["mediaSha256"], "editorial:read", async (c, p) => {
    const m = await svc.editorialMedia(c.tx, p.mediaSha256!);
    return m ? svc.mediaResponse(m) : notFound(c);
  }),
];

/** The editorial sub-path of a request ("/packages/..."), or null outside /api/v1/editorial. */
export function editorialPath(url: string): string | null {
  const p = new URL(url).pathname;
  const base = "/api/v1/editorial";
  if (p !== base && !p.startsWith(`${base}/`)) return null;
  const rest = p.slice(base.length).replace(/\/+$/, "");
  return rest === "" ? "/" : rest;
}

export function matchEditorialRoute(method: string, path: string): { def: Def; params: Params } | null {
  for (const def of ROUTES) {
    if (def.method !== method) continue;
    const m = def.pattern.exec(path);
    if (!m) continue;
    const params: Params = {};
    def.names.forEach((n, i) => (params[n] = m[i + 1]!));
    for (const k of ["revisionId", "presentationId", "findingId"]) if (params[k] !== undefined && normalizeUuid(params[k]) === null) return null;
    // A lesson path names a real calendar day (never cast to SQL `date` otherwise: 404, not 22008 / 500).
    if (params.date !== undefined && !isLearningDay(params.date)) return null;
    return { def, params };
  }
  return null;
}

/**
 * The expected-actor binding of a request (step 3 above): null = no refusal. `actor` is the one
 * loadActor has just validated in THIS request's transaction (never the header). A header that is
 * present but not exactly one lowercase UUID is refused like a mismatch (400): a value that cannot
 * name the actor is never ignored.
 */
export function actorBindingRefusal(req: Request, actor: Actor, requestId: string): Response | null {
  const expected = req.headers.get(EDITORIAL_ACTOR_HEADER);
  if (expected === null) return null;
  if (!EDITORIAL_ACTOR_PATTERN.test(expected)) return problem(400, "editorial_actor_mismatch", { requestId });
  return expected === actor.userId.toLowerCase() ? null : problem(409, "editorial_actor_mismatch", { requestId });
}

const closed = staffApiHandler("pedagogie");

/** The route handler of every method of /api/v1/editorial/[[...path]]. */
export async function editorialHandler(req: Request): Promise<Response> {
  let mode;
  try {
    mode = editorialMode();
  } catch {
    return problem(500, "internal_error");
  }
  if (mode === "disabled") return closed(req);
  const expected = expectedPurposeClass(mode);
  const path = editorialPath(req.url);
  const matched = path === null ? null : matchEditorialRoute(req.method, path);
  const def = matched?.def;
  const mutating = def?.method === "POST";
  return withActor(
    req,
    async (actor, ctx) => {
      // The feature lives only on a database whose SQL class is the mode's: otherwise the closed answers.
      const scope = await svc.purposeClass(ctx.tx);
      if (scope !== expected) {
        const d = decideStaffArea({ kind: "actor", actor }, "pedagogie");
        return problem(d.allow ? 404 : d.status, d.allow ? "not_found" : d.code, { requestId: ctx.requestId });
      }
      const roles = await svc.editorialRoles(ctx.tx);
      if (roles.length === 0) return problem(403, "forbidden", { requestId: ctx.requestId });
      // Before the action and its idempotency record: a request prepared for another adult does nothing.
      const mismatch = actorBindingRefusal(req, actor, ctx.requestId);
      if (mismatch) return mismatch;
      if (!matched || !def) return problem(404, "not_found", { requestId: ctx.requestId });
      const d = decideEditorialAction(roles, def.action);
      if (!d.allow) return problem(d.status, d.code, { requestId: ctx.requestId });
      return def.run({ tx: ctx.tx, actor, requestId: ctx.requestId, key: ctx.idempotencyKey, scope: expected }, matched.params, ctx.body);
    },
    {
      mutating,
      idempotent: mutating,
      body: def?.bodyFor ? def.bodyFor(expected) : def?.body,
      maxBodyBytes: def?.maxBodyBytes ?? EDITORIAL_MAX_BODY_BYTES,
      abort: editorialAbort,
    },
  );
}

/**
 * TEKA-V2-P07C /api/v1/admin/* router (the local Superadmin console).
 *
 * DISABLED (default; every release / production build): every method answers exactly as the reserved staff area of
 * Phase 3B (staffApiHandler("admin")): 401 / 403 mfa_required / 403 staff_functions_unavailable / 403 forbidden.
 *
 * FIXTURE (src/server/admin/config.ts): each route through withActor (session, assurance, request context, same-origin
 * JSON for the one mutation, strict bounded body, no-store, problem+json), then a fast pre-check (an unrevoked
 * superadmin grant in THIS request's identity: anyone else, editorial staff included, gets 403 before any SQL), then
 * ONE function of migration 0030, which re-derives the actor in SQL on its own (and the database class). Unknown paths:
 * 404.
 *
 *   GET  /admin/overview                        counts
 *   GET  /admin/households?apres=<uuid>          keyset page of households (opaque ids, counts)
 *   GET  /admin/enrollments                      counts per source / year / class
 *   GET  /admin/calendars                        calendar versions (summaries)
 *   GET  /admin/lessons                          edition inventory per class and month
 *   GET  /admin/editions?avant=<iso>&id=<uuid>   keyset page of edition events (actor by role only)
 *   GET  /admin/media?type=&serie=&revue=&droits=&q=&page=   media inventory page with review state and blockers
 *   GET  /admin/media/{sha256}                   preview bytes of this server's store (no-store, nosniff, sandbox)
 *   POST /admin/media/reviews                    record a review / rights-evidence decision (fresh step-up, audit_event)
 *   GET  /admin/readiness                        school days vs visible lessons per month and class, open gates
 *   GET  /admin/backups                          backup rehearsal receipts (no secret, no path)
 * Staff-role revocation and the restricted audit read are delivered by the SECURITY stream (07-C); until it is merged
 * their paths answer 404 like any unknown path.
 */
import { z } from "zod";
import type { Actor } from "../actor/actor";
import { json, problem } from "../http/problem";
import { withActor, type ActorCtx } from "../http/route";
import { staffApiHandler } from "../http/staff-api";
import { pilotMediaResponse } from "../v2/pilot/media";
import { backupStatus } from "./backups";
import { actorBindingRefusal } from "../editorial/routes";
import { adminConsoleModeOrClosed } from "./config";
import { adminAbort } from "./errors";
import { adminMediaFile, adminMediaInventory, filterMedia, parseMediaFilters } from "./media";
import { calendarViews, OPEN_GATES, publishedCalendar, readiness } from "./programme";
import * as svc from "./service";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export const mediaReviewBody = z.strictObject({
  mediaId: z.string().max(48).regex(/^MED2-[A-Z0-9]+(?:-[A-Z0-9]+)*$/),
  version: z.number().int().min(1).max(100_000),
  sha256: z.string().regex(/^[0-9a-f]{64}$/),
  decision: z.enum(svc.REVIEW_DECISIONS),
  rights: z.enum(svc.RIGHTS_STATUSES),
  note: z
    .string()
    .max(500)
    .transform((s) => s.trim())
    .nullable(),
});
export type MediaReviewBody = z.infer<typeof mediaReviewBody>;

const isSuperadmin = (a: Actor) => a.staffRoles.includes("superadmin");

function params(req: Request): URLSearchParams {
  return new URL(req.url).searchParams;
}

function sub(req: Request): string {
  const p = new URL(req.url).pathname;
  return p.startsWith("/api/v1/admin") ? p.slice("/api/v1/admin".length) || "/" : "/";
}

async function getRoute(req: Request, actor: Actor, ctx: ActorCtx<undefined>): Promise<Response> {
  if (!isSuperadmin(actor)) return problem(403, "forbidden", { requestId: ctx.requestId });
  const path = sub(req);
  const q = params(req);
  const tx = ctx.tx;
  if (path === "/overview") return json(200, await svc.adminOverview(tx));
  if (path === "/households") {
    const after = q.get("apres");
    if (after !== null && !UUID_RE.test(after)) return problem(404, "not_found", { requestId: ctx.requestId });
    return json(200, await svc.adminHouseholds(tx, after));
  }
  if (path === "/enrollments") return json(200, { rows: await svc.adminEnrollmentSummary(tx) });
  if (path === "/calendars") return json(200, { rows: calendarViews(await svc.adminCalendarVersions(tx)) });
  if (path === "/lessons") return json(200, { rows: await svc.adminLessonInventory(tx) });
  if (path === "/editions") {
    const at = q.get("avant");
    const id = q.get("id");
    const cursor = at && id && UUID_RE.test(id) && svc.validHistoryAt(at) ? { at, id } : null;
    return json(200, await svc.adminEditionHistory(tx, cursor));
  }
  if (path === "/media") {
    const inv = await adminMediaInventory(await svc.adminMediaReviews(tx));
    if (!inv.ok) return json(200, { state: "unavailable" });
    const f = parseMediaFilters(Object.fromEntries(q.entries()));
    return json(200, { state: "ok", manifests: inv.manifests, ...filterMedia(inv.assets, f) });
  }
  if (path === "/readiness") {
    const cal = publishedCalendar(calendarViews(await svc.adminCalendarVersions(tx)));
    return json(200, { calendar: cal ? { profileId: cal.profileId, versionNo: cal.versionNo } : null, months: readiness(cal, await svc.adminLessonInventory(tx)), gates: OPEN_GATES.map((g) => ({ ...g, state: "open" })) });
  }
  if (path === "/backups") {
    // Same SQL session check as the page (fixture class, SQL clock): 07-C fresh review MINOR-4.
    if (!(await svc.adminSessionOk(tx))) return problem(403, "forbidden", { requestId: ctx.requestId });
    return json(200, await backupStatus());
  }
  const media = /^\/media\/([0-9a-f]{64})$/.exec(path);
  if (media) {
    // Authorised by the SQL probe in this transaction (the file is read afterwards, outside any SQL).
    if (!(await svc.adminSessionOk(tx))) return problem(403, "forbidden", { requestId: ctx.requestId });
    const file = await adminMediaFile(media[1]!);
    return file ? pilotMediaResponse(file.entry, file.body, req, ctx.requestId) : problem(404, "not_found", { requestId: ctx.requestId });
  }
  return problem(404, "not_found", { requestId: ctx.requestId });
}

async function postReview(req: Request, actor: Actor, ctx: ActorCtx<MediaReviewBody>): Promise<Response> {
  if (!isSuperadmin(actor)) return problem(403, "forbidden", { requestId: ctx.requestId });
  // Bound to the Superadmin who opened the page (07-C review MINOR-7; same rule as the revocation form).
  const mismatch = actorBindingRefusal(req, actor, ctx.requestId);
  if (mismatch) return mismatch;
  const b = ctx.body;
  // The decision must name an exact entry of THIS server's media store (mediaId, version AND digest).
  const inv = await adminMediaInventory([]);
  if (!inv.ok || !inv.assets.some((a) => a.mediaId === b.mediaId && a.version === b.version && a.sha256 === b.sha256)) {
    return problem(404, "not_found", { requestId: ctx.requestId });
  }
  const id = await svc.recordMediaReview(ctx.tx, { mediaId: b.mediaId, version: b.version, sha256: b.sha256, decision: b.decision, rights: b.rights, note: b.note || null }, ctx.requestId);
  return json(201, { id, rightsCleared: false, productionEligible: false });
}

const closed = staffApiHandler("admin");

export function adminApiHandlers() {
  return {
    GET: (req: Request) => (adminConsoleModeOrClosed() === "disabled" ? closed(req) : withActor(req, (a, c) => getRoute(req, a, c), { abort: adminAbort })),
    POST: (req: Request) => {
      if (adminConsoleModeOrClosed() === "disabled") return closed(req);
      if (sub(req) !== "/media/reviews") {
        return withActor(req, (a, c) => Promise.resolve(isSuperadmin(a) ? problem(404, "not_found", { requestId: c.requestId }) : problem(403, "forbidden", { requestId: c.requestId })), { mutating: true });
      }
      return withActor(req, (a, c) => postReview(req, a, c), { mutating: true, body: mediaReviewBody, maxBodyBytes: 4096, abort: adminAbort });
    },
    OTHER: (req: Request) =>
      adminConsoleModeOrClosed() === "disabled"
        ? closed(req)
        : withActor(req, (a, c) => Promise.resolve(isSuperadmin(a) ? problem(404, "not_found", { requestId: c.requestId }) : problem(403, "forbidden", { requestId: c.requestId })), { mutating: true }),
  };
}

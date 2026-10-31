/**
 * Phase 3D.3 client contracts of the French /pedagogie UI.
 *
 * - RUNTIME shapes of every editorial mutation answer (a TypeScript generic is not validation): a
 *   success whose body does not match is NOT a success; the UI then treats the outcome as UNKNOWN
 *   and keeps the exact frozen request (components/editorial/action.ts).
 * - The definitive-refusal shape (a 4xx problem with a known code agreeing with the status).
 * - The JSON import file: exactly { lessons, assets } of the strict import contract (the expected
 *   latest revision number is added by the page from the state it showed, never by the file),
 *   read with a byte bound BEFORE parsing and validated with the same Zod contract the server
 *   applies (the server re-validates everything, including the full raster decode).
 */
import { z } from "zod";
import { IMPORT_MAX_BODY_BYTES, importRevisionBody } from "./editorial";
import { PROBLEM_CODES } from "./problem";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const id = z.string().regex(UUID);
const sha = z.string().regex(/^[0-9a-f]{64}$/);
const level = z.enum(["PS", "GS"]);

export const packageCreatedShape = z.object({ packageId: z.string().regex(/^TK-PKG-/), month: z.string(), levels: z.array(level), contentOrigin: z.string() });
export const revisionImportedShape = z.object({
  packageId: z.string(),
  packageRevisionId: id,
  revisionNo: z.number().int().min(1),
  manifestSha256: sha,
  contentOrigin: z.string(),
  lessonCount: z.number().int().min(1),
  assetCount: z.number().int().min(0),
  technicalGate: z.boolean(),
  supersededRevisionNo: z.number().int().nullable(),
});
export const transitionedShape = z.object({ packageRevisionId: id, manifestSha256: sha, state: z.enum(["in_review", "changes_requested", "ready_for_owner"]) });
export const findingRecordedShape = z.object({ findingId: id, packageRevisionId: id });
export const findingResolvedShape = z.object({ findingId: id, resolution: z.enum(["resolved", "wont_fix"]) });
export const gateDeclaredShape = z.object({ packageRevisionId: id, gate: z.enum(["pedagogical", "linguistic", "media"]), outcome: z.enum(["pass", "fail"]), method: z.literal("declared") });
export const presentedShape = z.object({ presentationId: id, packageRevisionId: id, manifestSha256: sha, summarySha256: sha, reviewEvidenceSha256: sha });
export const decidedShape = z.object({
  ownerDecisionId: id,
  packageRevisionId: id,
  manifestSha256: sha,
  decision: z.enum(["accepted", "rejected", "accepted_subset"]),
  // Phase 3E: + the simulated rehearsal kind (canonical_rehearsal databases only).
  decisionKind: z.enum(["fixture_authorization", "owner_acceptance", "rehearsal_authorization"]),
  visibility: z.enum(["family_app", "hidden"]),
  publishedLessons: z.number().int().min(0),
  operationId: id.nullable(),
});
export const madeVisibleShape = z.object({ packageRevisionId: id, ownerDecisionId: id, publishedLessons: z.number().int().min(0), operationId: id });
export const withdrawnShape = z.object({ packageRevisionId: id, withdrawnLessons: z.number().int().min(1), operationId: id, superseded: z.boolean() });
export const restoredShape = z.object({ packageRevisionId: id, restoredLessons: z.number().int().min(1), operationId: id });

/** A definitive editorial refusal: 4xx, known code, the same status in the body. */
export const editorialProblemShape = z.object({
  status: z.number().int().min(400).max(499),
  code: z.enum(PROBLEM_CODES),
  errors: z.array(z.object({ field: z.string(), code: z.string() })).optional(),
});
export type EditorialProblem = z.infer<typeof editorialProblemShape>;

/**
 * Root finding D3-REPLAY-AFTER-ACCOUNT-SWITCH: every /pedagogie mutation names the adult the page
 * was rendered for (the server-validated actor id, held in memory by the page, never displayed),
 * frozen with the request; the editorial route refuses it (409 editorial_actor_mismatch) when
 * the request's own validated actor differs, e.g. after another tab signed in as someone else.
 * An idempotency record is scoped to its actor: without this binding, the exact replay of A's
 * request would be a NEW operation of B. Exactly one lowercase UUID.
 */
export const EDITORIAL_ACTOR_HEADER = "X-Teka-Editorial-Actor";
export const EDITORIAL_ACTOR_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/* --------------------------------------------------------------------------- import file */
export const importFileShape = importRevisionBody.omit({ expectedLatestRevisionNo: true });
export type ImportFile = z.infer<typeof importFileShape>;

/** The file is read only up to the request cap of the import route (4 MiB). */
export const IMPORT_FILE_MAX_BYTES = IMPORT_MAX_BODY_BYTES - 1024;
export const IMPORT_FILE_MAX_ERRORS = 20;

/**
 * The French size hint of the file input: never an understatement of the real bound (Root finding
 * D3-IMPORT-FILE-READ-RACE noted a floored « 3 Mio » for a bound of almost 4 Mio). "moins de N Mio"
 * with N the bound rounded UP to a whole MiB: every accepted file is indeed under it.
 */
export function importSizeHint(maxBytes: number): string {
  return `moins de ${Math.ceil(maxBytes / (1024 * 1024))} Mio`;
}

export type ImportIssue = { path: string; code: string };
export type ImportParse =
  | { ok: true; file: ImportFile; summary: { PS: number; GS: number; dates: Record<"PS" | "GS", string[]>; assets: number; assetBytes: number; illustrated: number } }
  | { ok: false; reason: "too_large" | "not_json" | "invalid"; issues: ImportIssue[] };

/** Strict parse of an import file's text (its byte size checked by the caller first). */
export function parseImportFile(text: string): ImportParse {
  if (new TextEncoder().encode(text).length > IMPORT_FILE_MAX_BYTES) return { ok: false, reason: "too_large", issues: [] };
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return { ok: false, reason: "not_json", issues: [] };
  }
  const r = importFileShape.safeParse(raw);
  if (!r.success) {
    const issues = r.error.issues.slice(0, IMPORT_FILE_MAX_ERRORS).map((i) => ({ path: i.path.map(String).join("."), code: i.code === "custom" || i.code === "invalid_format" ? (i.message || i.code) : i.code }));
    return { ok: false, reason: "invalid", issues };
  }
  const f = r.data;
  const dates = { PS: [] as string[], GS: [] as string[] };
  for (const l of f.lessons) dates[l.level].push(l.date);
  dates.PS.sort();
  dates.GS.sort();
  const assetBytes = f.assets.reduce((s, a) => s + Math.floor((a.bytesBase64.length * 3) / 4), 0);
  return {
    ok: true,
    file: f,
    summary: { PS: dates.PS.length, GS: dates.GS.length, dates, assets: f.assets.length, assetBytes, illustrated: f.lessons.filter((l) => (l.illustrations ?? []).length > 0).length },
  };
}

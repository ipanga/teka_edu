/**
 * Phase 3D.2 editorial API contracts (/api/v1/editorial/*): strict request bodies (unknown fields
 * are refused with 422 unknown_field) and the response shapes. Never a client-chosen actor, role,
 * origin, proof, hash binding or technical-gate flag: the authoritative SQL functions derive all of
 * them (migration 0018). The expected `manifestSha256` a client sends is only a STALENESS check
 * (409 manifest_mismatch when it no longer matches); the binding itself is read by SQL.
 */
import { z } from "zod";
import { isLearningDay } from "./learning-dates";
import { lessonContent } from "./lesson";

export const SHA256 = /^[0-9a-f]{64}$/;
const sha = z.string().regex(SHA256, "invalid_sha256");
const text = (max: number) => z.string().trim().min(1).max(max);
/** Kept VERBATIM (no trim): the owner's own words. */
const verbatim = (max: number) => z.string().max(max).refine((v) => v.trim().length >= 1, "owner_words_required");
/**
 * A real calendar day BEFORE any SQL `::date` cast (finding D2-EDITORIAL-IMPOSSIBLE-CALENDAR-DATE):
 * "2026-09-31" or "2026-02-29" is 422 invalid_date, never a 22008 / 500. The accepted 3C.3 helper,
 * unchanged.
 */
const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "invalid_date").refine(isLearningDay, "invalid_date");
const level = z.enum(["PS", "GS"]);
const lessonRef = z.strictObject({ level, date: day });

export const EDITORIAL_MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;
export const IMPORT_MAX_LESSONS = 64;
export const IMPORT_MAX_ASSETS = 8;
/** Raw bytes per asset and per import (the base64 text is about 4/3 of it). */
export const ASSET_MAX_BYTES = 512 * 1024;
export const IMPORT_MAX_ASSET_BYTES = 2 * 1024 * 1024;
/** Request body cap of the import route (lessons + base64 assets), checked while reading. */
export const IMPORT_MAX_BODY_BYTES = 4 * 1024 * 1024;
export const EDITORIAL_MAX_BODY_BYTES = 16 * 1024;

export const createPackageBody = z.strictObject({
  month: z.string().regex(EDITORIAL_MONTH, "invalid_month"),
  levels: z.union([z.tuple([z.literal("PS")]), z.tuple([z.literal("GS")]), z.tuple([z.literal("PS"), z.literal("GS")])]),
});

export const assetInput = z.strictObject({
  mediaSha256: sha,
  mediaType: z.enum(["image/png", "image/jpeg", "image/webp"]),
  /** Standard base64 of the raw bytes; decoded and FULLY decoded by the server before SQL. */
  bytesBase64: z
    .string()
    .max(Math.ceil((ASSET_MAX_BYTES * 4) / 3) + 4)
    .regex(/^[A-Za-z0-9+/]+={0,2}$/, "invalid_base64"),
  altFr: text(300),
  provenanceKind: z.enum(["codex_generated", "licensed"]),
  provenanceReference: text(300),
  licence: text(300).nullable(),
});
export type AssetInput = z.infer<typeof assetInput>;

/**
 * An imported lesson: the 3C lesson contract (unchanged; its `date` is only shape-checked) plus
 * the editorial import boundary's real-calendar-day check, before the service's slot lookup casts it.
 */
const importedLesson = lessonContent.refine((l) => isLearningDay(l.date), { message: "invalid_date", path: ["date"] });

export const importRevisionBody = z.strictObject({
  /** The revision number the importer saw as the latest (0 = none): stale imports are 409. */
  expectedLatestRevisionNo: z.number().int().min(0).max(9999),
  lessons: z.array(importedLesson).min(1).max(IMPORT_MAX_LESSONS),
  assets: z.array(assetInput).max(IMPORT_MAX_ASSETS),
});
export type ImportRevisionBody = z.infer<typeof importRevisionBody>;

export const transitionBody = z.strictObject({
  manifestSha256: sha,
  action: z.enum(["submit_for_review", "request_changes", "mark_ready_for_owner"]),
  note: text(1000).nullable().optional(),
});

/**
 * Phase 3E (migration 0022): who the declared work is attributed to, as stated by the AUTHENTICATED
 * declarer (SQL records that adult; no field can name another person). Optional: the fixture and
 * rehearsal scopes always record 'synthetic_simulation' whatever is sent; a canonical_local
 * declaration or finding without it is refused (422 attribution_required). 'human_self_attested'
 * is a self-declaration of work the declarer personally performed, not a proof of identity or
 * expertise; 'ai_supervisory' is Codex's supervisory QA recorded by this account.
 */
export const DECLARED_ATTRIBUTIONS = ["ai_supervisory", "human_self_attested"] as const;
export type DeclaredAttribution = (typeof DECLARED_ATTRIBUTIONS)[number];
const attribution = z.enum(DECLARED_ATTRIBUTIONS).optional();

export const findingBody = z
  .strictObject({
    manifestSha256: sha,
    severity: z.enum(["blocking", "minor"]),
    category: z.enum(["content", "competency", "language", "media", "safety", "technical", "other"]),
    level: level.nullable().optional(),
    date: day.nullable().optional(),
    activityIndex: z.number().int().min(1).max(4).nullable().optional(),
    body: text(2000),
    attribution,
  })
  .refine((b) => ((b.level ?? null) === null) === ((b.date ?? null) === null), { message: "lesson_scope", path: ["date"] })
  .refine((b) => (b.activityIndex ?? null) === null || (b.level ?? null) !== null, { message: "lesson_scope", path: ["activityIndex"] });

export const resolutionBody = z.strictObject({
  resolution: z.enum(["resolved", "wont_fix"]),
  note: text(1000),
  resolvedInPackageRevisionId: z.uuid().nullable(),
});

/**
 * A declaration in the legacy FIXTURE scope only (Phase 3D, unchanged): it cites external evidence
 * by its SHA-256 and a reference. Nothing here verifies those bytes.
 */
export const gateBody = z.strictObject({
  manifestSha256: sha,
  gate: z.enum(["pedagogical", "linguistic", "media"]),
  outcome: z.enum(["pass", "fail"]),
  /** SHA-256 of the immutable evidence (e.g. Root's report file) the declaration cites. */
  evidenceSha256: sha,
  evidenceReference: text(300),
  declaration: text(1000),
  attribution,
});

/**
 * Phase 3E (Native05b gate item 4): a declaration in a canonical-shaped scope (canonical_rehearsal,
 * canonical_local). NO digest, actor, scope or name field: SQL builds the stored review document
 * (teka-declared-review/1) from the revision, the authenticated declarer, the resolved attribution,
 * this description of the work and the lineage findings, and computes its SHA-256 itself. An
 * optional external reference is kept as text the declarer named and is shown as unverified.
 */
export const reviewedGateBody = z.strictObject({
  manifestSha256: sha,
  gate: z.enum(["pedagogical", "linguistic", "media"]),
  outcome: z.enum(["pass", "fail"]),
  declaration: text(1000),
  /** What was actually reviewed and how (the declarer's own words, kept verbatim in the document). */
  work: text(4000),
  externalReference: text(300).nullable().optional(),
  attribution,
});
export type FixtureGateInput = z.infer<typeof gateBody>;
export type ReviewedGateInput = z.infer<typeof reviewedGateBody>;

export const presentationBody = z.strictObject({ manifestSha256: sha });

export const decisionBody = z
  .strictObject({
    manifestSha256: sha,
    decision: z.enum(["accepted", "rejected", "accepted_subset"]),
    acceptedScope: z.array(lessonRef).min(1).max(IMPORT_MAX_LESSONS).nullable(),
    visibility: z.enum(["family_app", "hidden"]),
    ownerWords: verbatim(2000),
  })
  .refine((b) => (b.decision === "accepted_subset") === (b.acceptedScope !== null), { message: "accepted_scope", path: ["acceptedScope"] })
  .refine((b) => b.decision !== "rejected" || b.visibility === "hidden", { message: "rejected_is_hidden", path: ["visibility"] });

export const visibilityBody = z.strictObject({ manifestSha256: sha, ownerWords: verbatim(2000) });

export const withdrawalBody = z.strictObject({
  manifestSha256: sha,
  /** null = every lesson currently published by this revision. */
  lessons: z.array(lessonRef).min(1).max(IMPORT_MAX_LESSONS).nullable(),
  reason: text(1000),
});

export const restorationBody = z.strictObject({
  manifestSha256: sha,
  lessons: z.array(lessonRef).min(1).max(IMPORT_MAX_LESSONS).nullable(),
});

export type EditorialRole = "pedagogical_admin" | "editorial_owner";
/** Phase 3E: owner_acceptance (genuine: canonical_local, or canonical_production since 0023, each in its own database) / rehearsal_authorization (simulated) / fixture_authorization (legacy fixtures). */
export type DecisionKind = "owner_acceptance" | "fixture_authorization" | "rehearsal_authorization";
/** Phase 3E attribution of a gate or finding; null = legacy / unattributed (rows before migration 0022). */
export type Attribution = "computed_system" | "ai_supervisory" | "human_self_attested" | "synthetic_simulation";
export type WorkflowState = "draft" | "in_review" | "changes_requested" | "ready_for_owner" | "owner_accepted" | "owner_rejected" | "published_local";

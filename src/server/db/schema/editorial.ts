/**
 * Phase 3D.2: editorial workflow records (global zone, no tenant, no RLS). Everything here is
 * ADDITIVE to the Phase 3C.2 publication contracts (learning.ts, migrations 0011/0012), which are
 * reused unchanged: monthly_package / package_revision / lesson_revision / lesson_activity /
 * lesson_activity_competency / owner_decision / published_lesson. Reviewed invariants, the
 * authoritative SQL functions, the NOLOGIN owner teka_editor and the grants: migration 0018.
 *
 * Every table is IMMUTABLE or APPEND-ONLY (0018 triggers refuse UPDATE / DELETE / TRUNCATE for
 * every role). Workflow state is never a mutable column: the state of a package revision is the
 * fold of its editorial_workflow_event rows, each state reached at most once (UNIQUE), so two
 * concurrent transitions have a single winner. Actor ids are pseudonymous adult ids (never an
 * address or a name); the actor's ROLE is recorded with each row because the capability, not the
 * person, is what the protocol attributes.
 *
 * - editorial_media: content-addressed raster bytes (PNG / JPEG / WebP, single frame, <= 512 KiB,
 *   bounded dimensions); the key is the SHA-256 of the stored bytes (database-checked).
 * - editorial_asset_descriptor: immutable French alt text + provenance bound to one media hash;
 *   correcting alt/provenance creates a NEW descriptor (same bytes allowed), never an edit.
 * - editorial_revision_asset: the descriptors bound to one package revision (= manifest assets,
 *   one per media hash); lesson content names an illustration by its media SHA-256.
 * - editorial_workflow_event / editorial_finding / editorial_finding_resolution /
 *   editorial_qa_gate: review history, revision-bound and manifest-hash-bound. A finding bears
 *   on its revision AND every later revision of the package until its explicit resolution (the
 *   0018 lineage); it is never copied.
 * - editorial_presentation: what the server showed to the editorial owner (summary + hash).
 * - owner_decision_attestation: 1:1 with an owner_decision recorded by the authoritative SQL
 *   function: the actor, session, presentation and the CONSUMED step-up proof read by SQL.
 * - owner_visibility_change: a previously accepted HIDDEN revision made family-visible.
 * - editorial_publication_event: per-lesson published / withdrawn / restored history; the
 *   effective availability helper (0018) honours the latest withdrawn / restored event.
 */
import { sql } from "drizzle-orm";
import { bigint, check, customType, date, foreignKey, index, integer, jsonb, pgTable, primaryKey, smallint, text, timestamp, unique, uuid } from "drizzle-orm/pg-core";
import { authUser } from "./auth";
import { CONTENT_ORIGINS, lessonRevision, ownerDecision, packageRevision } from "./learning";

const ts = (name: string) => timestamp(name, { withTimezone: true, mode: "date" });
const day = (name: string) => date(name, { mode: "string" });
const bytea = customType<{ data: Buffer; driverData: Buffer }>({ dataType: () => "bytea" });
const SHA = (col: string) => sql.raw(`"${col}" is not null and "${col}" ~ '^[0-9a-f]{64}$'`);

export const EDITORIAL_ROLES = ["pedagogical_admin", "editorial_owner"] as const;
export type EditorialRole = (typeof EDITORIAL_ROLES)[number];
export const MEDIA_TYPES = ["image/png", "image/jpeg", "image/webp"] as const;
export type MediaType = (typeof MEDIA_TYPES)[number];
export const PROVENANCE_KINDS = ["codex_generated", "licensed"] as const;
export const WORKFLOW_STATES = ["draft", "in_review", "changes_requested", "ready_for_owner", "owner_accepted", "owner_rejected", "published_local"] as const;
export type WorkflowState = (typeof WORKFLOW_STATES)[number];
export const FINDING_SEVERITIES = ["blocking", "minor"] as const;
export const FINDING_CATEGORIES = ["content", "competency", "language", "media", "safety", "technical", "other"] as const;
export const FINDING_RESOLUTIONS = ["resolved", "wont_fix"] as const;
export const QA_GATES = ["technical", "pedagogical", "linguistic", "media"] as const;
export type QaGate = (typeof QA_GATES)[number];
export const QA_GATE_METHODS = ["computed", "declared"] as const;
/**
 * Phase 3E (migration 0022) attribution of a gate or finding. NULL = legacy / unattributed (every
 * row written before 0022; never relabelled). computed_system: the technical gate. ai_supervisory:
 * Codex's supervisory QA recorded by the declaring account. human_self_attested: work the
 * authenticated declarer states they performed personally (a self-declaration, not a proof of
 * identity or expertise). synthetic_simulation: FORCED in the fixture and rehearsal scopes.
 */
export const ATTRIBUTIONS = ["computed_system", "ai_supervisory", "human_self_attested", "synthetic_simulation"] as const;
export type Attribution = (typeof ATTRIBUTIONS)[number];
/** What a finding may carry (a finding is never computed). */
export const FINDING_ATTRIBUTIONS = ["ai_supervisory", "human_self_attested", "synthetic_simulation"] as const;
export const PUBLICATION_EVENT_KINDS = ["published", "withdrawn", "restored"] as const;

/** Per-asset and per-image limits (also database CHECKs; the import adds aggregate caps). */
export const MEDIA_MAX_BYTES = 512 * 1024;
export const MEDIA_MAX_SIDE = 2048;
export const MEDIA_MAX_PIXELS = 4_194_304;

const inList = (col: string, values: readonly string[]) => sql.raw(`"${col}" in (${values.map((v) => `'${v}'`).join(", ")})`);

/* ----------------------------------------------------------------------------- media */
export const editorialMedia = pgTable(
  "editorial_media",
  {
    /** SHA-256 of `bytes` (database-checked). */
    sha256: text("sha256").primaryKey(),
    mediaType: text("media_type", { enum: MEDIA_TYPES }).notNull(),
    byteSize: integer("byte_size").notNull(),
    width: integer("width").notNull(),
    height: integer("height").notNull(),
    bytes: bytea("bytes").notNull(),
    createdAt: ts("created_at").notNull().defaultNow(),
  },
  (t) => [
    unique("editorial_media_type_key").on(t.sha256, t.mediaType),
    check("editorial_media_sha", SHA("sha256")),
    check("editorial_media_type_check", inList("media_type", MEDIA_TYPES)),
    check("editorial_media_size", sql`${t.byteSize} between 1 and ${sql.raw(String(MEDIA_MAX_BYTES))}`),
    check("editorial_media_dimensions", sql`${t.width} between 1 and ${sql.raw(String(MEDIA_MAX_SIDE))} and ${t.height} between 1 and ${sql.raw(String(MEDIA_MAX_SIDE))} and ${t.width}::bigint * ${t.height} <= ${sql.raw(String(MEDIA_MAX_PIXELS))}`),
  ],
);

export const editorialAssetDescriptor = pgTable(
  "editorial_asset_descriptor",
  {
    id: uuid("id").primaryKey().default(sql`gen_random_uuid()`),
    mediaSha256: text("media_sha256").notNull(),
    mediaType: text("media_type", { enum: MEDIA_TYPES }).notNull(),
    contentOrigin: text("content_origin", { enum: CONTENT_ORIGINS }).notNull(),
    altFr: text("alt_fr").notNull(),
    provenanceKind: text("provenance_kind", { enum: PROVENANCE_KINDS }).notNull(),
    /** Root (Codex) reference of the original image, or the source of a licensed one. */
    provenanceReference: text("provenance_reference").notNull(),
    licence: text("licence"),
    /** SHA-256 of the canonical descriptor document (database-checked). */
    descriptorSha256: text("descriptor_sha256").notNull(),
    createdByUserId: uuid("created_by_user_id")
      .notNull()
      .references(() => authUser.id, { onDelete: "restrict" }),
    createdAt: ts("created_at").notNull().defaultNow(),
  },
  (t) => [
    foreignKey({ name: "editorial_asset_descriptor_media_fk", columns: [t.mediaSha256, t.mediaType], foreignColumns: [editorialMedia.sha256, editorialMedia.mediaType] })
      .onDelete("restrict")
      .onUpdate("restrict"),
    unique("editorial_asset_descriptor_sha_key").on(t.descriptorSha256),
    unique("editorial_asset_descriptor_ref_key").on(t.id, t.descriptorSha256, t.mediaSha256),
    check("editorial_asset_descriptor_sha", SHA("descriptor_sha256")),
    check("editorial_asset_descriptor_origin_check", inList("content_origin", CONTENT_ORIGINS)),
    check("editorial_asset_descriptor_provenance_check", inList("provenance_kind", PROVENANCE_KINDS)),
    check("editorial_asset_descriptor_alt", sql`char_length(btrim(${t.altFr})) between 1 and 300`),
    check("editorial_asset_descriptor_reference", sql`char_length(btrim(${t.provenanceReference})) between 1 and 300`),
    check("editorial_asset_descriptor_licence", sql`(${t.provenanceKind} = 'licensed') = (${t.licence} is not null) and (${t.licence} is null or char_length(btrim(${t.licence})) between 1 and 300)`),
  ],
);

/** The descriptors of one package revision (exactly the manifest's `assets`, checked at commit). */
export const editorialRevisionAsset = pgTable(
  "editorial_revision_asset",
  {
    packageRevisionId: uuid("package_revision_id")
      .notNull()
      .references(() => packageRevision.id, { onDelete: "restrict", onUpdate: "restrict" }),
    descriptorId: uuid("descriptor_id").notNull(),
    descriptorSha256: text("descriptor_sha256").notNull(),
    mediaSha256: text("media_sha256").notNull(),
  },
  (t) => [
    primaryKey({ name: "editorial_revision_asset_pkey", columns: [t.packageRevisionId, t.descriptorId] }),
    unique("editorial_revision_asset_sha_key").on(t.packageRevisionId, t.descriptorSha256),
    // Lesson content refers to an illustration by the SHA-256 of its bytes: one descriptor per
    // media hash in a revision, so the reference is unambiguous.
    unique("editorial_revision_asset_media_key").on(t.packageRevisionId, t.mediaSha256),
    foreignKey({
      name: "editorial_revision_asset_descriptor_fk",
      columns: [t.descriptorId, t.descriptorSha256, t.mediaSha256],
      foreignColumns: [editorialAssetDescriptor.id, editorialAssetDescriptor.descriptorSha256, editorialAssetDescriptor.mediaSha256],
    })
      .onDelete("restrict")
      .onUpdate("restrict"),
  ],
);

/* -------------------------------------------------------------------------- workflow */
export const editorialWorkflowEvent = pgTable(
  "editorial_workflow_event",
  {
    id: bigint("id", { mode: "number" }).primaryKey().generatedAlwaysAsIdentity(),
    packageRevisionId: uuid("package_revision_id")
      .notNull()
      .references(() => packageRevision.id, { onDelete: "restrict", onUpdate: "restrict" }),
    fromState: text("from_state", { enum: WORKFLOW_STATES }),
    toState: text("to_state", { enum: WORKFLOW_STATES }).notNull(),
    /** The manifest SHA-256 of the revision at the time of the transition (database-checked). */
    manifestSha256: text("manifest_sha256").notNull(),
    actorUserId: uuid("actor_user_id")
      .notNull()
      .references(() => authUser.id, { onDelete: "restrict" }),
    actorRole: text("actor_role", { enum: EDITORIAL_ROLES }).notNull(),
    note: text("note"),
    recordedAt: ts("recorded_at").notNull().defaultNow(),
  },
  (t) => [
    // Each state at most once per revision: a single winner for every transition.
    unique("editorial_workflow_event_state_key").on(t.packageRevisionId, t.toState),
    check("editorial_workflow_event_to_check", inList("to_state", WORKFLOW_STATES)),
    check("editorial_workflow_event_from_check", sql`${t.fromState} is null or ${sql.raw(`"from_state" in (${WORKFLOW_STATES.map((v) => `'${v}'`).join(", ")})`)}`),
    check("editorial_workflow_event_start", sql`(${t.fromState} is null) = (${t.toState} = 'draft')`),
    check("editorial_workflow_event_role_check", inList("actor_role", EDITORIAL_ROLES)),
    check("editorial_workflow_event_sha", SHA("manifest_sha256")),
    check("editorial_workflow_event_note", sql`${t.note} is null or char_length(btrim(${t.note})) between 1 and 1000`),
  ],
);

export const editorialFinding = pgTable(
  "editorial_finding",
  {
    id: uuid("id").primaryKey().default(sql`gen_random_uuid()`),
    packageRevisionId: uuid("package_revision_id")
      .notNull()
      .references(() => packageRevision.id, { onDelete: "restrict", onUpdate: "restrict" }),
    manifestSha256: text("manifest_sha256").notNull(),
    severity: text("severity", { enum: FINDING_SEVERITIES }).notNull(),
    category: text("category", { enum: FINDING_CATEGORIES }).notNull(),
    /** Optional lesson scope (level + date together) and activity (needs a lesson). */
    level: text("level", { enum: ["PS", "GS"] }),
    lessonDate: day("lesson_date"),
    activityIndex: smallint("activity_index"),
    body: text("body").notNull(),
    actorUserId: uuid("actor_user_id")
      .notNull()
      .references(() => authUser.id, { onDelete: "restrict" }),
    actorRole: text("actor_role", { enum: EDITORIAL_ROLES }).notNull(),
    recordedAt: ts("recorded_at").notNull().defaultNow(),
    /** Phase 3E (0022): NULL = legacy; see ATTRIBUTIONS. */
    attribution: text("attribution", { enum: FINDING_ATTRIBUTIONS }),
  },
  (t) => [
    unique("editorial_finding_ref_key").on(t.id, t.packageRevisionId),
    check("editorial_finding_severity_check", inList("severity", FINDING_SEVERITIES)),
    check("editorial_finding_category_check", inList("category", FINDING_CATEGORIES)),
    check("editorial_finding_scope", sql`(${t.level} is null) = (${t.lessonDate} is null) and (${t.activityIndex} is null or (${t.level} is not null and ${t.activityIndex} between 1 and 4))`),
    check("editorial_finding_level_check", sql`${t.level} is null or ${t.level} in ('PS', 'GS')`),
    check("editorial_finding_body", sql`char_length(btrim(${t.body})) between 1 and 2000`),
    check("editorial_finding_role_check", inList("actor_role", EDITORIAL_ROLES)),
    check("editorial_finding_sha", SHA("manifest_sha256")),
    check("editorial_finding_attribution_check", sql`${t.attribution} is null or ${t.attribution} in ('ai_supervisory', 'human_self_attested', 'synthetic_simulation')`),
    index("editorial_finding_revision_idx").on(t.packageRevisionId),
  ],
);

/** At most one resolution per finding (append-only; a resolved finding is final). */
export const editorialFindingResolution = pgTable(
  "editorial_finding_resolution",
  {
    findingId: uuid("finding_id").primaryKey(),
    packageRevisionId: uuid("package_revision_id").notNull(),
    resolution: text("resolution", { enum: FINDING_RESOLUTIONS }).notNull(),
    /** The later revision of the same package that carries the correction, if any. */
    resolvedInPackageRevisionId: uuid("resolved_in_package_revision_id").references(() => packageRevision.id, { onDelete: "restrict", onUpdate: "restrict" }),
    note: text("note").notNull(),
    actorUserId: uuid("actor_user_id")
      .notNull()
      .references(() => authUser.id, { onDelete: "restrict" }),
    actorRole: text("actor_role", { enum: EDITORIAL_ROLES }).notNull(),
    recordedAt: ts("recorded_at").notNull().defaultNow(),
  },
  (t) => [
    foreignKey({ name: "editorial_finding_resolution_finding_fk", columns: [t.findingId, t.packageRevisionId], foreignColumns: [editorialFinding.id, editorialFinding.packageRevisionId] })
      .onDelete("restrict")
      .onUpdate("restrict"),
    check("editorial_finding_resolution_check", inList("resolution", FINDING_RESOLUTIONS)),
    check("editorial_finding_resolution_note", sql`char_length(btrim(${t.note})) between 1 and 1000`),
    check("editorial_finding_resolution_role_check", inList("actor_role", EDITORIAL_ROLES)),
  ],
);

/**
 * QA gate outcomes, append-only; the LATEST row per (revision, gate) counts. The technical gate
 * is computed by SQL from the immutable revision (method 'computed', with its report); the
 * pedagogical, linguistic and media gates are declarations citing immutable evidence by SHA-256
 * and reference (method 'declared'): never a software proof of pedagogy. Phase 3E (0022): each new
 * row states WHO the work is attributed to (`attribution`); rows written before 0022 are legacy /
 * unattributed and are never presented as verified human work.
 */
export const editorialQaGate = pgTable(
  "editorial_qa_gate",
  {
    id: bigint("id", { mode: "number" }).primaryKey().generatedAlwaysAsIdentity(),
    packageRevisionId: uuid("package_revision_id")
      .notNull()
      .references(() => packageRevision.id, { onDelete: "restrict", onUpdate: "restrict" }),
    manifestSha256: text("manifest_sha256").notNull(),
    gate: text("gate", { enum: QA_GATES }).notNull(),
    outcome: text("outcome", { enum: ["pass", "fail"] }).notNull(),
    method: text("method", { enum: QA_GATE_METHODS }).notNull(),
    evidenceSha256: text("evidence_sha256").notNull(),
    evidenceReference: text("evidence_reference").notNull(),
    declaration: text("declaration").notNull(),
    /** Computed technical gate only: the issue report the outcome was derived from. */
    report: jsonb("report"),
    actorUserId: uuid("actor_user_id")
      .notNull()
      .references(() => authUser.id, { onDelete: "restrict" }),
    actorRole: text("actor_role", { enum: EDITORIAL_ROLES }).notNull(),
    recordedAt: ts("recorded_at").notNull().defaultNow(),
    /** Phase 3E (0022): NULL = legacy; computed gates are computed_system (see ATTRIBUTIONS). */
    attribution: text("attribution", { enum: ATTRIBUTIONS }),
    /**
     * Phase 3E (0022, Native05b): the STORED declared-review document (teka-declared-review/1) of a
     * canonical-shaped declaration, built and hashed by SQL (evidence_sha256 = its SHA-256). NULL for
     * computed gates, fixture declarations (legacy external evidence) and every row before 0022.
     */
    evidenceDocument: jsonb("evidence_document"),
  },
  (t) => [
    check("editorial_qa_gate_gate_check", inList("gate", QA_GATES)),
    check("editorial_qa_gate_outcome_check", sql`${t.outcome} in ('pass', 'fail')`),
    // The method domain is EXACTLY these two values (the equivalence below alone would accept
    // any other text as a declaration; the 0018 guard refuses it too).
    check("editorial_qa_gate_method_check", inList("method", QA_GATE_METHODS)),
    check("editorial_qa_gate_method", sql`(${t.gate} = 'technical') = (${t.method} = 'computed') and (${t.method} = 'computed') = (${t.report} is not null)`),
    check("editorial_qa_gate_report_object", sql`${t.report} is null or jsonb_typeof(${t.report}) = 'object'`),
    check("editorial_qa_gate_sha", SHA("manifest_sha256")),
    check("editorial_qa_gate_evidence_sha", SHA("evidence_sha256")),
    check("editorial_qa_gate_reference", sql`char_length(btrim(${t.evidenceReference})) between 1 and 300`),
    check("editorial_qa_gate_declaration", sql`char_length(btrim(${t.declaration})) between 1 and 1000`),
    check("editorial_qa_gate_role_check", inList("actor_role", EDITORIAL_ROLES)),
    check("editorial_qa_gate_attribution_check", sql`${t.attribution} is null or ${t.attribution} in ('computed_system', 'ai_supervisory', 'human_self_attested', 'synthetic_simulation')`),
    check("editorial_qa_gate_attribution_method", sql`${t.attribution} is null or (${t.method} = 'computed') = (${t.attribution} = 'computed_system')`),
    check("editorial_qa_gate_evidence_document", sql`${t.evidenceDocument} is null or (${t.method} = 'declared' and jsonb_typeof(${t.evidenceDocument}) = 'object')`),
    index("editorial_qa_gate_revision_idx").on(t.packageRevisionId, t.gate),
  ],
);

/** What the decision view showed to the editorial owner, computed and hashed by SQL. */
export const editorialPresentation = pgTable(
  "editorial_presentation",
  {
    id: uuid("id").primaryKey().default(sql`gen_random_uuid()`),
    packageRevisionId: uuid("package_revision_id")
      .notNull()
      .references(() => packageRevision.id, { onDelete: "restrict", onUpdate: "restrict" }),
    manifestSha256: text("manifest_sha256").notNull(),
    presentedToUserId: uuid("presented_to_user_id")
      .notNull()
      .references(() => authUser.id, { onDelete: "restrict" }),
    /** The authentication session it was shown in (no FK: sessions are deleted, history is not). */
    sessionId: uuid("session_id").notNull(),
    summary: jsonb("summary").notNull(),
    summarySha256: text("summary_sha256").notNull(),
    presentedAt: ts("presented_at").notNull().defaultNow(),
  },
  (t) => [
    unique("editorial_presentation_ref_key").on(t.id, t.packageRevisionId),
    check("editorial_presentation_sha", SHA("manifest_sha256")),
    check("editorial_presentation_summary_sha", SHA("summary_sha256")),
    check("editorial_presentation_summary_object", sql`jsonb_typeof(${t.summary}) = 'object'`),
  ],
);

/**
 * 1:1 attestation of an owner_decision written by the authoritative SQL decision function: the
 * facts SQL itself read (actor, session, role, epoch, consumed step-up proof, presentation).
 * Never a client field. Every decision recorded by the function has one (0018 commit check).
 */
export const ownerDecisionAttestation = pgTable(
  "owner_decision_attestation",
  {
    ownerDecisionId: uuid("owner_decision_id").primaryKey(),
    packageRevisionId: uuid("package_revision_id").notNull(),
    presentationId: uuid("presentation_id").notNull(),
    actorUserId: uuid("actor_user_id")
      .notNull()
      .references(() => authUser.id, { onDelete: "restrict" }),
    actorRole: text("actor_role").notNull(),
    sessionId: uuid("session_id").notNull(),
    securityEpoch: bigint("security_epoch", { mode: "number" }).notNull(),
    /** The consumed auth_step_up proof (no FK: proofs go with their session; history stays). */
    stepUpId: uuid("step_up_id").notNull(),
    stepUpVerifiedAt: ts("step_up_verified_at").notNull(),
    /** clock_timestamp() taken by the function AFTER every lock wait. */
    decidedAt: ts("decided_at").notNull(),
    boundManifestSha256: text("bound_manifest_sha256").notNull(),
  },
  (t) => [
    foreignKey({ name: "owner_decision_attestation_decision_fk", columns: [t.ownerDecisionId, t.packageRevisionId], foreignColumns: [ownerDecision.id, ownerDecision.packageRevisionId] })
      .onDelete("restrict")
      .onUpdate("restrict"),
    foreignKey({ name: "owner_decision_attestation_presentation_fk", columns: [t.presentationId, t.packageRevisionId], foreignColumns: [editorialPresentation.id, editorialPresentation.packageRevisionId] })
      .onDelete("restrict")
      .onUpdate("restrict"),
    unique("owner_decision_attestation_presentation_key").on(t.presentationId),
    unique("owner_decision_attestation_step_up_key").on(t.stepUpId),
    check("owner_decision_attestation_role", sql`${t.actorRole} = 'editorial_owner'`),
    check("owner_decision_attestation_epoch", sql`${t.securityEpoch} >= 1`),
    check("owner_decision_attestation_fresh_proof", sql`${t.decidedAt} >= ${t.stepUpVerifiedAt} and ${t.decidedAt} <= ${t.stepUpVerifiedAt} + interval '600 seconds'`),
    check("owner_decision_attestation_sha", SHA("bound_manifest_sha256")),
  ],
);

/** A previously accepted HIDDEN revision made family-visible by the editorial owner (Root Q7). */
export const ownerVisibilityChange = pgTable(
  "owner_visibility_change",
  {
    id: bigint("id", { mode: "number" }).primaryKey().generatedAlwaysAsIdentity(),
    ownerDecisionId: uuid("owner_decision_id").notNull(),
    packageRevisionId: uuid("package_revision_id").notNull(),
    toScope: text("to_scope").notNull(),
    /** The owner's own words, verbatim. */
    ownerWords: text("owner_words").notNull(),
    actorUserId: uuid("actor_user_id")
      .notNull()
      .references(() => authUser.id, { onDelete: "restrict" }),
    actorRole: text("actor_role").notNull(),
    sessionId: uuid("session_id").notNull(),
    stepUpId: uuid("step_up_id").notNull(),
    boundManifestSha256: text("bound_manifest_sha256").notNull(),
    recordedAt: ts("recorded_at").notNull().defaultNow(),
  },
  (t) => [
    foreignKey({ name: "owner_visibility_change_decision_fk", columns: [t.ownerDecisionId, t.packageRevisionId], foreignColumns: [ownerDecision.id, ownerDecision.packageRevisionId] })
      .onDelete("restrict")
      .onUpdate("restrict"),
    // One hidden -> visible change per decision (single winner).
    unique("owner_visibility_change_once_key").on(t.ownerDecisionId),
    unique("owner_visibility_change_step_up_key").on(t.stepUpId),
    check("owner_visibility_change_scope", sql`${t.toScope} = 'family_app'`),
    check("owner_visibility_change_role", sql`${t.actorRole} = 'editorial_owner'`),
    check("owner_visibility_change_words", sql`char_length(btrim(${t.ownerWords})) between 1 and 2000`),
    check("owner_visibility_change_sha", SHA("bound_manifest_sha256")),
  ],
);

/** Per-lesson publication history (append-only); one operation = one operation_id. */
export const editorialPublicationEvent = pgTable(
  "editorial_publication_event",
  {
    id: bigint("id", { mode: "number" }).primaryKey().generatedAlwaysAsIdentity(),
    operationId: uuid("operation_id").notNull(),
    kind: text("kind", { enum: PUBLICATION_EVENT_KINDS }).notNull(),
    packageRevisionId: uuid("package_revision_id").notNull(),
    ownerDecisionId: uuid("owner_decision_id").notNull(),
    lessonRevisionId: uuid("lesson_revision_id").notNull(),
    academicYearId: text("academic_year_id").notNull(),
    level: text("level", { enum: ["PS", "GS"] }).notNull(),
    lessonDate: day("lesson_date").notNull(),
    reason: text("reason"),
    actorUserId: uuid("actor_user_id")
      .notNull()
      .references(() => authUser.id, { onDelete: "restrict" }),
    actorRole: text("actor_role", { enum: EDITORIAL_ROLES }).notNull(),
    sessionId: uuid("session_id").notNull(),
    stepUpId: uuid("step_up_id").notNull(),
    recordedAt: ts("recorded_at").notNull().defaultNow(),
  },
  (t) => [
    foreignKey({ name: "editorial_publication_event_decision_fk", columns: [t.ownerDecisionId, t.packageRevisionId], foreignColumns: [ownerDecision.id, ownerDecision.packageRevisionId] })
      .onDelete("restrict")
      .onUpdate("restrict"),
    foreignKey({ name: "editorial_publication_event_lesson_fk", columns: [t.lessonRevisionId, t.packageRevisionId], foreignColumns: [lessonRevision.id, lessonRevision.packageRevisionId] })
      .onDelete("restrict")
      .onUpdate("restrict"),
    unique("editorial_publication_event_operation_key").on(t.operationId, t.lessonRevisionId),
    check("editorial_publication_event_kind_check", inList("kind", PUBLICATION_EVENT_KINDS)),
    check("editorial_publication_event_level_check", sql`${t.level} in ('PS', 'GS')`),
    check("editorial_publication_event_reason", sql`(${t.kind} = 'withdrawn') = (${t.reason} is not null) and (${t.reason} is null or char_length(btrim(${t.reason})) between 1 and 1000)`),
    check("editorial_publication_event_role_check", inList("actor_role", EDITORIAL_ROLES)),
    check("editorial_publication_event_owner_only", sql`${t.kind} = 'withdrawn' or ${t.actorRole} = 'editorial_owner'`),
    index("editorial_publication_event_lesson_idx").on(t.lessonRevisionId, t.id),
  ],
);

/** Not a table: documents that every editorial row is global (no household id anywhere). */
export const EDITORIAL_TABLES = [
  "editorial_media",
  "editorial_asset_descriptor",
  "editorial_revision_asset",
  "editorial_workflow_event",
  "editorial_finding",
  "editorial_finding_resolution",
  "editorial_qa_gate",
  "editorial_presentation",
  "owner_decision_attestation",
  "owner_visibility_change",
  "editorial_publication_event",
] as const;

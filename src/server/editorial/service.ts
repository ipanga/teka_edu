/**
 * Phase 3D.2 editorial service: thin, deny-by-default application layer over the authoritative
 * SQL functions of migration 0018. It never decides an actor, role, origin, proof, hash binding or
 * gate outcome: SQL derives them. The application only
 *   - validates the strict request body (Zod) and, for an import, the full lesson contract with the
 *     real slot tags (validateLesson) and every raster asset (FULL decode, assets.ts) - SQL then
 *     re-checks the same rules on the stored data;
 *   - runs the mutation in the ONE request-context transaction in the reviewed lock order:
 *       advisory "teka.idem.v1:<actor>:<operation>:<resource>:<key>" (first, decides nothing)
 *       -> teka_editorial_authorize(operation, action) (SQL: adult -> session -> fresh clock ->
 *       actor and capability of THIS operation; no proof, no write) -> stored replay (read-only)
 *       -> the SQL function (adult -> session -> proof -> package [-> media] key -> fresh clock
 *       -> checks -> writes) -> idempotency record -> audit (ids only).
 *     A replay is therefore answered only to an adult SQL still authorises AFTER the wait; it
 *     needs no new step-up and consumes nothing. The HTTP layer takes no lock of its own besides
 *     the advisory one (the adult / session locks are SQL's, in SQL's order).
 * Every refusal is thrown out of the transaction (nothing kept, including a consumed proof) and
 * answered by errors.ts. Reads are plain SELECTs of global content and editorial tables, allowed
 * only to an adult whose editorial role SQL validated for THIS request.
 *
 * Phase 3E (migration 0022): the route and the pages serve a request only when the SQL database
 * class (purposeClass, re-read in EVERY request) is the one of the configured mode; that class is
 * then the request's execution `scope`. The scope-specific text rules ([ESSAI SYNTHÉTIQUE] labels in
 * a rehearsal, no reserved marker in genuine content) are pre-checked here for readable 422s; the
 * SQL functions and the 0022 guards decide independently. An optional `attribution` of declared
 * gates and findings is passed to SQL only when given (older call shapes stay unchanged). A
 * declaration in a canonical-shaped scope sends no digest: SQL stores the review document it builds
 * and hashes (Native05b).
 */
import { createHash } from "node:crypto";
import { sql } from "drizzle-orm";
import type { Actor } from "../actor/actor";
import type { ContextTx } from "../db/context";
import { json } from "../http/problem";
import { recordAudit } from "../services/audit";
import { findLiveRecord, fingerprint, storeRecordReplacingExpired, type Scope } from "../services/idempotency";
import { checkAsset } from "./assets";
import type { PurposeClass } from "./config";
import { EditorialRefusal } from "./errors";
import type { EditorialRoleName } from "../authz/policy";
import { IMPORT_MAX_ASSET_BYTES, type DeclaredAttribution, type FixtureGateInput, type ImportRevisionBody, type ReviewedGateInput } from "@/shared/contracts/editorial";
import { LESSON_RULES_CONSOLIDATION, validateLesson, type SlotTag } from "@/shared/contracts/lesson";
import type { FieldError } from "@/shared/contracts/problem";
import { documentHasReservedMarker, isGenuineScope, REHEARSAL_PREFIX, scopeTextIssue, type ExecutionScope, type ScopeTextIssue } from "@/shared/contracts/provenance";

export type EditorialCtx = { tx: ContextTx; actor: Actor; requestId: string; key: string | null; scope: ExecutionScope };

/* ------------------------------------------------------------------------ gate + roles */
/**
 * Which schema generation this database has, from the catalog only (to_regprocedure / to_regclass /
 * pg_attribute need no grant: no journal, catalog or table privilege is added for this check). Every
 * 0022 object is listed: the class helper and the purpose table it reads, and the other 0022 markers
 * (scope / marker helpers, the new editorial_qa_gate columns).
 */
export type PurposeSchemaFacts = {
  classHelper: boolean;
  purposeTable: boolean;
  scopeHelper: boolean;
  markerHelper: boolean;
  newGateColumns: boolean;
};

/**
 * Native05b gate item 1. "class": the complete 0022 pair exists, ask SQL. "legacy": a DEMONSTRABLY
 * pre-0022 schema (none of the 0022 objects exists: the reviewed journal prefixes of the A upgrade
 * tests), where the exact Phase 3D rule answers. "closed": anything in between (e.g. a purpose table
 * or another 0022 object present while the class helper is missing, or the reverse): a partial,
 * damaged or tampered new schema never falls back to the legacy fixture class.
 */
export function purposeLookup(f: PurposeSchemaFacts): "class" | "legacy" | "closed" {
  if (f.classHelper && f.purposeTable) return "class";
  if (!f.classHelper && !f.purposeTable && !f.scopeHelper && !f.markerHelper && !f.newGateColumns) return "legacy";
  return "closed";
}

/**
 * The SQL class of THIS database for THIS request (migration 0022 teka_database_purpose_class): a
 * valid sealed purpose, the legacy fixture class of an unsealed disposable database, or closed.
 * The schema generation is read first (purposeLookup), so no undefined function is ever called and
 * no SQL error is caught: an error of the class helper itself aborts the request (fail closed).
 * Never cached.
 */
export async function purposeClass(tx: ContextTx): Promise<PurposeClass> {
  const facts = await tx.execute<{ c: boolean; t: boolean; s: boolean; m: boolean; g: boolean }>(sql`
    select to_regprocedure('public.teka_database_purpose_class()') is not null as c,
           to_regclass('public.database_purpose') is not null as t,
           to_regprocedure('public.teka_manifest_execution_scope(jsonb)') is not null as s,
           to_regprocedure('public.teka_editorial_marker(text, boolean)') is not null as m,
           exists (select 1 from pg_catalog.pg_attribute a
                    where a.attrelid = to_regclass('public.editorial_qa_gate') and a.attname in ('attribution', 'evidence_document') and not a.attisdropped) as g`);
  const f = facts.rows[0];
  if (!f) return "closed";
  const lookup = purposeLookup({ classHelper: f.c === true, purposeTable: f.t === true, scopeHelper: f.s === true, markerHelper: f.m === true, newGateColumns: f.g === true });
  if (lookup === "closed") return "closed";
  if (lookup === "legacy") {
    const r = await tx.execute<{ d: boolean }>(sql`select public.teka_is_disposable_database() as d`);
    return r.rows[0]?.d === true ? "fictional_fixture" : "closed";
  }
  const r = await tx.execute<{ c: string | null }>(sql`select public.teka_database_purpose_class() as c`);
  const c = r.rows[0]?.c;
  return c === "fictional_fixture" || c === "canonical_rehearsal" || c === "canonical_local" || c === "canonical_production" ? c : "closed";
}

/** A scope-rule refusal of free text (422; nothing is sent to SQL). */
function checkText(scope: ExecutionScope, text: string | null | undefined, labelled: boolean): void {
  const issue: ScopeTextIssue | null = scopeTextIssue(scope, text, labelled);
  if (issue) throw new EditorialRefusal(422, issue);
}

/** The context adult's editorial roles, validated by SQL on its fresh clock ([] for anyone else). */
export async function editorialRoles(tx: ContextTx): Promise<EditorialRoleName[]> {
  const r = await tx.execute<{ roles: string[] | null }>(sql`select public.teka_editorial_roles() as roles`);
  return (r.rows[0]?.roles ?? []).filter((x): x is EditorialRoleName => x === "pedagogical_admin" || x === "editorial_owner");
}

/* ---------------------------------------------------------------------- mutation runner */
type Mutation = {
  /** Audit action and idempotency operation, e.g. "editorial.revision.import" (SQL's capability map key). */
  operation: string;
  /** The transition action (its capability differs per action); null for every other operation. */
  action?: string | null;
  /** Idempotency resource key (package or revision id). */
  resource: string;
  /** The validated request body (fingerprinted with the operation). */
  input: unknown;
  status: 200 | 201;
  targetType: string;
  call: () => Promise<Record<string, unknown>>;
  targetId: (result: Record<string, unknown>) => string;
};

export async function mutate(c: EditorialCtx, m: Mutation): Promise<Response> {
  if (!c.key) throw new EditorialRefusal(400, "idempotency_key_required");
  const scope: Scope = { actorUserId: c.actor.userId, householdId: null, operation: m.operation, resourceKey: m.resource, key: c.key };
  const fp = fingerprint(m.operation, m.input);
  // 1. The same adult's same request is serialised here (first lock of the request).
  await c.tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${`teka.idem.v1:${c.actor.userId}:${m.operation}:${m.resource}:${c.key}`}, 0))`);
  // 2. AFTER that wait and BEFORE any stored answer is read: SQL re-validates the session, MFA,
  //    lifetimes and the capability of this exact operation on its fresh clock (refusals throw
  //    TKE01; the route's earlier role probe ran before the wait and decides nothing here).
  await c.tx.execute(sql`select public.teka_editorial_authorize(${m.operation}, ${m.action ?? null}) as r`);
  // 3. A stored answer of exactly this scope: same body = the same answer, nothing new happens.
  const stored = await findLiveRecord(c.tx, scope);
  if (stored) {
    if (stored.fingerprint !== fp) throw new EditorialRefusal(409, "idempotency_key_reused");
    return json(stored.response.status, stored.response.body, { "Idempotent-Replay": "true" });
  }
  // 4. The authoritative SQL function (its own lock order; refusals throw TKE01).
  const result = await m.call();
  // 5. The answer for a replay, then the audit (pseudonymous ids only).
  const n = await storeRecordReplacingExpired(c.tx, scope, fp, { status: m.status, body: result });
  if (n !== 1) throw new Error("editorial idempotency record not written");
  await recordAudit(c.tx, {
    actorType: "adult",
    actorUserId: c.actor.userId,
    action: m.operation,
    outcome: "success",
    targetType: m.targetType,
    targetId: m.targetId(result),
    requestId: c.requestId,
  });
  return json(m.status, result);
}

async function callJson(tx: ContextTx, q: ReturnType<typeof sql>): Promise<Record<string, unknown>> {
  const r = await tx.execute<{ r: Record<string, unknown> }>(q);
  const out = r.rows[0]?.r;
  if (!out || typeof out !== "object") throw new Error("editorial function returned no result");
  return out;
}

const asJson = (v: unknown) => JSON.stringify(v);

/* --------------------------------------------------------------------------- mutations */
export function createPackage(c: EditorialCtx, b: { month: string; levels: string[] }): Promise<Response> {
  return mutate(c, {
    operation: "editorial.package.create",
    resource: b.month,
    input: b,
    status: 201,
    targetType: "monthly_package",
    targetId: (r) => String(r.packageId),
    call: () =>
      callJson(
        c.tx,
        sql`select public.teka_editorial_create_package(${b.month}, array(select jsonb_array_elements_text(${asJson(b.levels)}::jsonb))) as r`,
      ),
  });
}

/**
 * Per-lesson validation issues against the REAL slot tags of the sealed projection (fast, detailed
 * 422), plus the scope's provenance rule (Phase 3E): a rehearsal title starts with the rehearsal
 * label and the document never carries [FICTIF]; genuine canonical content carries no reserved
 * marker in any string (the ordinary word "fictif" stays allowed).
 */
async function lessonIssues(tx: ContextTx, packageId: string, body: ImportRevisionBody, scope: ExecutionScope): Promise<FieldError[]> {
  const pkg = await tx.execute<{ curriculum_revision_id: string }>(sql`select curriculum_revision_id from monthly_package where id = ${packageId}`);
  const rev = pkg.rows[0]?.curriculum_revision_id;
  if (!rev) return [];
  const errors: FieldError[] = [];
  for (const [i, l] of body.lessons.entries()) {
    const r = await tx.execute<{ kind: SlotTag["kind"]; competency_id: string; readiness_check: boolean }>(
      sql`select kind, competency_id, readiness_check from lesson_slot_tag where curriculum_revision_id = ${rev} and level = ${l.level} and date = ${l.date}::date`,
    );
    // Phase 3E A2: every NEW editorial import is validated with teka-lesson-rules/2, selected
    // HERE and nowhere else (no request body, caller or mode chooses it); SQL (0021) applies the
    // same version, stamps it in the immutable manifest and computes the technical report with it.
    // The rules/1 fixture fallback of Phase 3D stays in lesson.ts only for historical controls
    // and the test-only seeder.
    const issues = validateLesson(
      l,
      r.rows.map((x) => ({ kind: x.kind, competencyId: x.competency_id, readinessCheck: x.readiness_check })),
      { rules: LESSON_RULES_CONSOLIDATION },
    );
    for (const issue of issues) errors.push({ field: `lessons.${i}`, code: issue });
    if (scope === "canonical_rehearsal" && (!l.title.startsWith(REHEARSAL_PREFIX) || documentHasReservedMarker(l, true))) errors.push({ field: `lessons.${i}`, code: "rehearsal_title_label" });
    if (isGenuineScope(scope) && documentHasReservedMarker(l)) errors.push({ field: `lessons.${i}`, code: "reserved_marker" });
  }
  return errors;
}

export type ImportOutcome = { kind: "invalid"; errors: FieldError[] } | { kind: "response"; response: Response };

export async function importRevision(c: EditorialCtx, packageId: string, body: ImportRevisionBody): Promise<ImportOutcome> {
  const errors = await lessonIssues(c.tx, packageId, body, c.scope);
  if (errors.length > 0) return { kind: "invalid", errors };
  // Phase 3E: the asset descriptions carry the label of the scope (SQL re-checks it).
  for (const a of body.assets) {
    checkText(c.scope, a.altFr, true);
    checkText(c.scope, a.provenanceReference, true);
    checkText(c.scope, a.licence, false);
  }
  // Every asset fully decoded by the server; the dimensions are the decoder's.
  const assets: Record<string, unknown>[] = [];
  let total = 0;
  for (const a of body.assets) {
    const checked = await checkAsset(a);
    if (!checked.ok) throw new EditorialRefusal(422, checked.code);
    total += checked.bytes.length;
    if (total > IMPORT_MAX_ASSET_BYTES) throw new EditorialRefusal(422, "asset_too_large");
    assets.push({ ...a, width: checked.width, height: checked.height });
  }
  const response = await mutate(c, {
    operation: "editorial.revision.import",
    resource: packageId,
    input: body,
    status: 201,
    targetType: "package_revision",
    targetId: (r) => String(r.packageRevisionId),
    call: () =>
      callJson(
        c.tx,
        sql`select public.teka_editorial_import_revision(${packageId}, ${body.expectedLatestRevisionNo}::int, ${asJson(body.lessons)}::jsonb, ${asJson(assets)}::jsonb) as r`,
      ),
  });
  return { kind: "response", response };
}

export function transition(c: EditorialCtx, rev: string, b: { manifestSha256: string; action: string; note?: string | null }): Promise<Response> {
  checkText(c.scope, b.note, false);
  return mutate(c, {
    operation: "editorial.revision.transition",
    action: b.action,
    resource: rev,
    input: b,
    status: 200,
    targetType: "package_revision",
    targetId: () => rev,
    call: () => callJson(c.tx, sql`select public.teka_editorial_transition(${rev}::uuid, ${b.manifestSha256}, ${b.action}, ${b.note ?? null}) as r`),
  });
}

export function recordFinding(
  c: EditorialCtx,
  rev: string,
  b: {
    manifestSha256: string;
    severity: string;
    category: string;
    level?: string | null;
    date?: string | null;
    activityIndex?: number | null;
    body: string;
    attribution?: DeclaredAttribution;
  },
): Promise<Response> {
  checkText(c.scope, b.body, false);
  const head = sql`${rev}::uuid, ${b.manifestSha256}, ${b.severity}, ${b.category}, ${b.level ?? null}, ${b.date ?? null}::date, ${b.activityIndex ?? null}::smallint, ${b.body}`;
  return mutate(c, {
    operation: "editorial.finding.record",
    resource: rev,
    input: b,
    status: 201,
    targetType: "editorial_finding",
    targetId: (r) => String(r.findingId),
    call: () =>
      callJson(
        c.tx,
        b.attribution === undefined
          ? sql`select public.teka_editorial_record_finding(${head}) as r`
          : sql`select public.teka_editorial_record_finding(${head}, ${b.attribution}) as r`,
      ),
  });
}

export function resolveFinding(c: EditorialCtx, findingId: string, b: { resolution: string; note: string; resolvedInPackageRevisionId: string | null }): Promise<Response> {
  checkText(c.scope, b.note, false);
  return mutate(c, {
    operation: "editorial.finding.resolve",
    resource: findingId,
    input: b,
    status: 200,
    targetType: "editorial_finding",
    targetId: () => findingId,
    call: () =>
      callJson(c.tx, sql`select public.teka_editorial_resolve_finding(${findingId}::uuid, ${b.resolution}, ${b.note}, ${b.resolvedInPackageRevisionId}::uuid) as r`),
  });
}

/**
 * A gate declaration. The FIXTURE scope keeps the legacy citation of external evidence (unchanged
 * call shapes). A canonical-shaped scope sends no digest: the SQL definer stores the review
 * document it builds and hashes (Native05b gate item 4); the route already chose the strict body of
 * the request's scope, and a mismatch is refused here before any SQL.
 */
export function declareGate(c: EditorialCtx, rev: string, b: FixtureGateInput | ReviewedGateInput): Promise<Response> {
  checkText(c.scope, b.declaration, true);
  let query: ReturnType<typeof sql>;
  if ("work" in b) {
    if (c.scope === "fictional_fixture") throw new EditorialRefusal(422, "validation_failed");
    checkText(c.scope, b.work, false);
    checkText(c.scope, b.externalReference, false);
    // No digest argument: SQL builds, stores and hashes the review document.
    query = sql`select public.teka_editorial_declare_gate(${rev}::uuid, ${b.manifestSha256}, ${b.gate}, ${b.outcome}, null, ${b.externalReference ?? null}, ${b.declaration}, ${b.attribution ?? null}, ${b.work}) as r`;
  } else {
    if (c.scope !== "fictional_fixture") throw new EditorialRefusal(422, "validation_failed");
    checkText(c.scope, b.evidenceReference, false);
    const head = sql`${rev}::uuid, ${b.manifestSha256}, ${b.gate}, ${b.outcome}, ${b.evidenceSha256}, ${b.evidenceReference}, ${b.declaration}`;
    query = b.attribution === undefined ? sql`select public.teka_editorial_declare_gate(${head}) as r` : sql`select public.teka_editorial_declare_gate(${head}, ${b.attribution}) as r`;
  }
  return mutate(c, {
    operation: "editorial.gate.declare",
    resource: rev,
    input: b,
    status: 201,
    targetType: "package_revision",
    targetId: () => rev,
    call: () => callJson(c.tx, query),
  });
}

export function present(c: EditorialCtx, rev: string, b: { manifestSha256: string }): Promise<Response> {
  return mutate(c, {
    operation: "editorial.revision.present",
    resource: rev,
    input: b,
    status: 201,
    targetType: "editorial_presentation",
    targetId: (r) => String(r.presentationId),
    call: () => callJson(c.tx, sql`select public.teka_editorial_present(${rev}::uuid, ${b.manifestSha256}) as r`),
  });
}

export function decide(
  c: EditorialCtx,
  presentationId: string,
  b: { manifestSha256: string; decision: string; acceptedScope: { level: string; date: string }[] | null; visibility: string; ownerWords: string },
): Promise<Response> {
  checkText(c.scope, b.ownerWords, true);
  return mutate(c, {
    operation: "editorial.revision.decide",
    resource: presentationId,
    input: b,
    status: 201,
    targetType: "owner_decision",
    targetId: (r) => String(r.ownerDecisionId),
    call: () =>
      callJson(
        c.tx,
        sql`select public.teka_editorial_decide(${presentationId}::uuid, ${b.manifestSha256}, ${b.decision}, ${b.acceptedScope === null ? null : asJson(b.acceptedScope)}::jsonb, ${b.visibility}, ${b.ownerWords}) as r`,
      ),
  });
}

export function makeVisible(c: EditorialCtx, rev: string, b: { manifestSha256: string; ownerWords: string }): Promise<Response> {
  checkText(c.scope, b.ownerWords, true);
  return mutate(c, {
    operation: "editorial.revision.make_visible",
    resource: rev,
    input: b,
    status: 200,
    targetType: "package_revision",
    targetId: () => rev,
    call: () => callJson(c.tx, sql`select public.teka_editorial_make_visible(${rev}::uuid, ${b.manifestSha256}, ${b.ownerWords}) as r`),
  });
}

export function withdraw(c: EditorialCtx, rev: string, b: { manifestSha256: string; lessons: { level: string; date: string }[] | null; reason: string }): Promise<Response> {
  checkText(c.scope, b.reason, false);
  return mutate(c, {
    operation: "editorial.revision.withdraw",
    resource: rev,
    input: b,
    status: 200,
    targetType: "package_revision",
    targetId: () => rev,
    call: () =>
      callJson(c.tx, sql`select public.teka_editorial_withdraw(${rev}::uuid, ${b.manifestSha256}, ${b.lessons === null ? null : asJson(b.lessons)}::jsonb, ${b.reason}) as r`),
  });
}

export function restore(c: EditorialCtx, rev: string, b: { manifestSha256: string; lessons: { level: string; date: string }[] | null }): Promise<Response> {
  return mutate(c, {
    operation: "editorial.revision.restore",
    resource: rev,
    input: b,
    status: 200,
    targetType: "package_revision",
    targetId: () => rev,
    call: () => callJson(c.tx, sql`select public.teka_editorial_restore(${rev}::uuid, ${b.manifestSha256}, ${b.lessons === null ? null : asJson(b.lessons)}::jsonb) as r`),
  });
}

/* ------------------------------------------------------------------------------- reads */
const STATE = sql.raw(`(select e.to_state from editorial_workflow_event e where e.package_revision_id = r.id order by e.id desc limit 1)`);

export async function listPackages(tx: ContextTx): Promise<unknown[]> {
  const r = await tx.execute(sql`
    select p.id as "packageId", p.month, p.levels, p.content_origin as "contentOrigin", p.academic_year_id as "academicYear",
           (select json_build_object('packageRevisionId', r.id, 'revisionNo', r.revision_no, 'manifestSha256', r.manifest_sha256, 'state', ${STATE})
              from package_revision r where r.package_id = p.id order by r.revision_no desc limit 1) as "latestRevision"
      from monthly_package p order by p.month, p.id`);
  return r.rows;
}

type Row = Record<string, unknown>;

export async function getPackage(tx: ContextTx, packageId: string): Promise<Row | null> {
  const p = await tx.execute(sql`select id as "packageId", month, levels, content_origin as "contentOrigin", academic_year_id as "academicYear", curriculum_revision_id as "curriculumRevisionId" from monthly_package where id = ${packageId}`);
  if (!p.rows[0]) return null;
  const revisions = await tx.execute(sql`
    select r.id as "packageRevisionId", r.revision_no as "revisionNo", r.manifest_sha256 as "manifestSha256", r.created_at as "createdAt", ${STATE} as state,
           jsonb_array_length(r.manifest->'lessons') as "lessonCount"
      from package_revision r where r.package_id = ${packageId} order by r.revision_no desc`);
  return { ...p.rows[0], revisions: revisions.rows };
}

export async function getRevision(tx: ContextTx, rev: string): Promise<Row | null> {
  const head = await tx.execute(sql`
    select r.id as "packageRevisionId", r.package_id as "packageId", r.revision_no as "revisionNo", r.content_origin as "contentOrigin",
           r.manifest, r.manifest_sha256 as "manifestSha256", r.created_at as "createdAt", ${STATE} as state,
           not exists (select 1 from package_revision n where n.package_id = r.package_id and n.revision_no > r.revision_no) as latest
      from package_revision r where r.id = ${rev}::uuid`);
  if (!head.rows[0]) return null;
  // One statement after another on the request transaction (never concurrent on one connection).
  const workflow = await tx.execute(
    sql`select from_state as "from", to_state as "to", actor_role as "actorRole", note, recorded_at as "recordedAt" from editorial_workflow_event where package_revision_id = ${rev}::uuid order by id`,
  );
  // Phase 3E: the attribution and stored review document columns (migration 0022) read through the
  // row's JSON form, so a schema before 0022 answers null (= legacy / unattributed, no stored
  // document) instead of failing.
  const gates = await tx.execute(sql`select q.gate, q.outcome, q.method, q.evidence_sha256 as "evidenceSha256", q.evidence_reference as "evidenceReference", q.declaration, q.report,
                            q.actor_role as "actorRole", q.recorded_at as "recordedAt", (to_jsonb(q) ->> 'attribution') as attribution,
                            (to_jsonb(q) -> 'evidence_document') as "evidenceDocument"
                     from editorial_qa_gate q where q.package_revision_id = ${rev}::uuid order by q.id`);
  // The finding LINEAGE (same rule as 0018 teka_editorial_lineage_findings): this revision's and
  // every earlier revision's findings of the package, with their resolution; `open` is relative
  // to THIS revision (a correction bound to a later revision does not close it here).
  const findings = await tx.execute(sql`select f.id as "findingId", fr.revision_no as "revisionNo", (f.package_revision_id <> r.id) as carried,
                          f.severity, f.category, f.level, f.lesson_date::text as date, f.activity_index as "activityIndex", f.body, f.actor_role as "actorRole", f.recorded_at as "recordedAt",
                          (to_jsonb(f) ->> 'attribution') as attribution,
                          x.resolution, x.note as "resolutionNote", x.actor_role as "resolutionRole", x.resolved_in_package_revision_id as "resolvedInPackageRevisionId",
                          not exists (select 1 from editorial_finding_resolution y left join package_revision b on b.id = y.resolved_in_package_revision_id
                                       where y.finding_id = f.id and (b.id is null or b.revision_no <= r.revision_no)) as open
                     from package_revision r
                     join package_revision fr on fr.package_id = r.package_id and fr.revision_no <= r.revision_no
                     join editorial_finding f on f.package_revision_id = fr.id
                     left join editorial_finding_resolution x on x.finding_id = f.id
                    where r.id = ${rev}::uuid order by fr.revision_no, f.recorded_at, f.id`);
  const assets = await tx.execute(sql`select d.media_sha256 as "mediaSha256", d.descriptor_sha256 as "descriptorSha256", d.media_type as "mediaType", d.alt_fr as "altFr", d.provenance_kind as "provenanceKind",
                          d.provenance_reference as "provenanceReference", d.licence, m.width, m.height, m.byte_size as "byteSize"
                     from editorial_revision_asset a join editorial_asset_descriptor d on d.id = a.descriptor_id join editorial_media m on m.sha256 = d.media_sha256
                    where a.package_revision_id = ${rev}::uuid order by d.descriptor_sha256`);
  const decision = await tx.execute(sql`select d.id as "ownerDecisionId", d.decision_kind as "decisionKind", d.decision, d.accepted_scope as "acceptedScope", d.owner_words as "ownerWords", d.visibility_scope as "visibility",
                          d.decided_on::text as "decidedOn", d.recorded_by_label as "recordedByLabel",
                          exists (select 1 from owner_visibility_change v where v.owner_decision_id = d.id) as "madeVisible"
                     from owner_decision d where d.package_revision_id = ${rev}::uuid`);
  const lessons = await tx.execute(sql`select l.level, l.lesson_date::text as date, l.content->>'title' as title, l.content_sha256 as "contentSha256",
                          (exists (select 1 from published_lesson p where p.lesson_revision_id = l.id)) as published,
                          public.teka_lesson_revision_is_publishable(l.id) as available,
                          (select e.kind from editorial_publication_event e where e.lesson_revision_id = l.id and e.kind in ('withdrawn', 'restored') order by e.id desc limit 1) as "lastSafetyEvent"
                     from lesson_revision l where l.package_revision_id = ${rev}::uuid order by l.level, l.lesson_date`);
  return { ...head.rows[0], workflow: workflow.rows, gates: gates.rows, findings: findings.rows, assets: assets.rows, decision: decision.rows[0] ?? null, lessons: lessons.rows };
}

export async function getLesson(tx: ContextTx, rev: string, level: string, date: string): Promise<Row | null> {
  const r = await tx.execute(sql`
    select l.id as "lessonRevisionId", l.level, l.lesson_date::text as date, l.content, l.content_sha256 as "contentSha256",
           (select json_agg(json_build_object('activityIndex', a.activity_index, 'kind', a.kind, 'optional', a.optional, 'minutes', a.minutes,
                   'competencies', (select json_agg(json_build_object('tagKind', c.tag_kind, 'competencyId', c.competency_id) order by c.tag_kind, c.competency_id)
                                      from lesson_activity_competency c where c.lesson_revision_id = a.lesson_revision_id and c.activity_index = a.activity_index))
                   order by a.activity_index)
              from lesson_activity a where a.lesson_revision_id = l.id) as activities
      from lesson_revision l where l.package_revision_id = ${rev}::uuid and l.level = ${level} and l.lesson_date = ${date}::date`);
  return r.rows[0] ?? null;
}

/* ------------------------------------------------------------------------------- media */
export type MediaBytes = { mediaType: string; bytes: Buffer };

async function mediaRow(tx: ContextTx, sha: string): Promise<MediaBytes | null> {
  const r = await tx.execute<{ media_type: string; bytes: Buffer }>(sql`select media_type, bytes from editorial_media where sha256 = ${sha}`);
  const row = r.rows[0];
  if (!row) return null;
  // Defence in depth: the stored bytes still hash to their key.
  if (createHash("sha256").update(row.bytes).digest("hex") !== sha) return null;
  return { mediaType: row.media_type, bytes: row.bytes };
}

/** Editorial preview: any stored media bound to a revision (the caller holds a validated editorial role). */
export async function editorialMedia(tx: ContextTx, sha: string): Promise<MediaBytes | null> {
  const bound = await tx.execute(sql`select 1 from editorial_revision_asset where media_sha256 = ${sha} limit 1`);
  return bound.rows[0] ? mediaRow(tx, sha) : null;
}

/**
 * Household read (Root refinement): a known SHA-256 alone is never enough. The media must be an
 * illustration of (a) a lesson CURRENTLY available (effective publication) for the child's open
 * enrollment level and year, (b) the pinned revision of one of THIS child's sessions, or (c,
 * Phase 3D.3) the pinned SOURCE revision of a catch-up block recorded in one of THIS child's
 * sessions (the session page renders that historical activity guide); sessions and events are
 * read under row-level security as the request's adult. The caller has already authorised
 * child:read on current facts.
 */
export async function householdMedia(tx: ContextTx, childId: string, sha: string): Promise<MediaBytes | null> {
  const ill = sql`exists (select 1 from jsonb_array_elements(coalesce(l.content->'illustrations', '[]'::jsonb)) i where i->>'mediaSha256' = ${sha})`;
  const r = await tx.execute(sql`
    select 1
     where exists (select 1 from child_enrollment e
                     join published_lesson p on p.academic_year_id = e.academic_year_id and p.level = e.level
                     join lesson_revision l on l.id = p.lesson_revision_id
                    where e.child_id = ${childId}::uuid and e.closed_at is null and public.teka_lesson_revision_is_publishable(l.id) and ${ill})
        or exists (select 1 from learning_session s join lesson_revision l on l.id = s.planned_lesson_revision_id
                    where s.child_id = ${childId}::uuid and ${ill})
        or exists (select 1 from learning_session s join activity_event ev on ev.session_id = s.id
                     join lesson_revision l on l.id = ev.source_lesson_revision_id
                    where s.child_id = ${childId}::uuid and ${ill})`);
  return r.rows[0] ? mediaRow(tx, sha) : null;
}

/** Raster bytes with fixed headers: no-store, nosniff, no referrer, sandboxed, same-origin only. */
export function mediaResponse(m: MediaBytes): Response {
  return new Response(new Uint8Array(m.bytes), {
    status: 200,
    headers: {
      "Content-Type": m.mediaType,
      "Content-Length": String(m.bytes.length),
      "Cache-Control": "no-store, max-age=0",
      Pragma: "no-cache",
      "X-Content-Type-Options": "nosniff",
      "Referrer-Policy": "no-referrer",
      "Content-Security-Policy": "default-src 'none'; sandbox",
      "Cross-Origin-Resource-Policy": "same-origin",
      "Content-Disposition": "inline",
    },
  });
}

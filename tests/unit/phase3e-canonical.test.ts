/**
 * Phase 3E B / C / D (Root gate 05): canonical editorial readiness, owner access and practical QA,
 * PURE parts and STATIC review aids only. Migration 0022 is AUTHORED, NOT APPLIED: this suite reads
 * its text (never executes it); its behaviour is covered by the PREPARED real-PostgreSQL suites
 * (tests/integration/editorial-canonical.test.ts, operator-provisioning.test.ts) and the rehearsal
 * E2E, which run only after Root's exact SQL review.
 *
 * - modes: canonical_rehearsal (test / ci, strictly disposable) and canonical_local (local, teka_dev,
 *   explicit confirmation); production and every other combination refused;
 * - provenance helpers (reserved markers vs the ordinary word "fictif"; manifest scope);
 * - the separate synthetic rehearsal builder on all 426 slots (rules/2, labelled, no [FICTIF]);
 * - request / response contracts (optional attribution; the rehearsal decision kind);
 * - 0022 statement inventory, frozen history (0000-0021 + the 22-entry journal prefix), snapshot
 *   deltas = the drizzle schema, availability / actor / definer deltas;
 * - the application wiring (SQL class per request) and the operator commands (pure validation,
 *   adult-first lock order, TTY-only address input).
 */
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { checkSealTarget, SealRefused } from "../../scripts/operator/seal-purpose-lib";
import {
  EditorialProvisionRefused,
  PARTICIPATION_STATEMENT,
  validateEditorialProvisionInput,
  type EditorialProvisionInput,
} from "../../scripts/operator/provision-editorial-lib";
import { buildProjection } from "@/server/curriculum/build";
import { ATTRIBUTIONS, FINDING_ATTRIBUTIONS } from "@/server/db/schema/editorial";
import { DECISION_KINDS } from "@/server/db/schema/learning";
import { CANONICAL_LOCAL_CONFIRMATION, EditorialConfigError, expectedPurposeClass, parseEditorialMode } from "@/server/editorial/config";
import { decisionBody, findingBody, gateBody } from "@/shared/contracts/editorial";
import { decidedShape, gateDeclaredShape } from "@/shared/contracts/editorial-ui";
import { LESSON_RULES_CONSOLIDATION, lessonContent, validateLesson, type SlotTag } from "@/shared/contracts/lesson";
import { documentHasReservedMarker, hasReservedMarker, isRehearsalTitle, manifestScope, REHEARSAL_PREFIX, scopeTextIssue } from "@/shared/contracts/provenance";
import { REHEARSAL_OWNER_WORDS, rehearsalAsset, rehearsalDeclaration, rehearsalLesson } from "../fixtures/editorial/rehearsal";

const ROOT = path.resolve(import.meta.dirname, "../..");
const read = (p: string) => readFileSync(path.join(ROOT, p), "utf8");
const sha = (p: string) => createHash("sha256").update(readFileSync(path.join(ROOT, p))).digest("hex");
const M = "src/server/db/migrations/";

/* ------------------------------------------------------------------------------- modes */
describe("editorial modes (src/server/editorial/config.ts)", () => {
  const disposable = "postgres://teka_app:x@db:5432/teka_e2e_rehearsal01";
  const dev = "postgres://teka_app:x@db:5432/teka_dev";
  const ok = (env: Record<string, string | undefined>) => parseEditorialMode(env);
  const bad = (env: Record<string, string | undefined>) => expect(() => parseEditorialMode(env)).toThrow(EditorialConfigError);

  it("canonical_rehearsal: only TEKA_ENV test / ci with a strictly disposable database", () => {
    expect(ok({ TEKA_EDITORIAL_FEATURE: "canonical_rehearsal", TEKA_ENV: "test", DATABASE_URL: disposable })).toBe("canonical_rehearsal");
    expect(ok({ TEKA_EDITORIAL_FEATURE: "canonical_rehearsal", TEKA_ENV: "ci", DATABASE_URL: "postgres://teka_app:x@localhost:5432/teka_test_abcdef_1234" })).toBe("canonical_rehearsal");
    for (const env of [
      { TEKA_ENV: "local", DATABASE_URL: disposable },
      { TEKA_ENV: "production", DATABASE_URL: disposable },
      { TEKA_ENV: "test", DATABASE_URL: dev },
      { TEKA_ENV: "test", DATABASE_URL: "postgres://teka_app:x@db:5432/teka_ci" },
      { TEKA_ENV: "test", DATABASE_URL: "postgres://teka_app:x@example.org:5432/teka_e2e_rehearsal01" },
      { TEKA_ENV: "test" },
      { TEKA_ENV: "test", DATABASE_URL: disposable, TEKA_EDITORIAL_CANONICAL_CONFIRM: CANONICAL_LOCAL_CONFIRMATION },
    ]) {
      bad({ TEKA_EDITORIAL_FEATURE: "canonical_rehearsal", ...env });
    }
  });

  it("canonical_local: only TEKA_ENV local, the isolated teka_dev AND the exact explicit confirmation (one accidental flip is not enough)", () => {
    expect(CANONICAL_LOCAL_CONFIRMATION).toBe("local-canonical-teka_dev");
    expect(ok({ TEKA_EDITORIAL_FEATURE: "canonical_local", TEKA_ENV: "local", DATABASE_URL: dev, TEKA_EDITORIAL_CANONICAL_CONFIRM: CANONICAL_LOCAL_CONFIRMATION })).toBe("canonical_local");
    for (const env of [
      { TEKA_ENV: "local", DATABASE_URL: dev },
      { TEKA_ENV: "local", DATABASE_URL: dev, TEKA_EDITORIAL_CANONICAL_CONFIRM: "yes" },
      { TEKA_ENV: "local", DATABASE_URL: dev, TEKA_EDITORIAL_CANONICAL_CONFIRM: "local-canonical-teka_ci" },
      { TEKA_ENV: "production", DATABASE_URL: dev, TEKA_EDITORIAL_CANONICAL_CONFIRM: CANONICAL_LOCAL_CONFIRMATION },
      { TEKA_ENV: "test", DATABASE_URL: dev, TEKA_EDITORIAL_CANONICAL_CONFIRM: CANONICAL_LOCAL_CONFIRMATION },
      { TEKA_ENV: "ci", DATABASE_URL: dev, TEKA_EDITORIAL_CANONICAL_CONFIRM: CANONICAL_LOCAL_CONFIRMATION },
      { TEKA_ENV: "local", DATABASE_URL: disposable, TEKA_EDITORIAL_CANONICAL_CONFIRM: CANONICAL_LOCAL_CONFIRMATION },
      { TEKA_ENV: "local", DATABASE_URL: "postgres://teka_app:x@db:5432/teka_ci", TEKA_EDITORIAL_CANONICAL_CONFIRM: CANONICAL_LOCAL_CONFIRMATION },
      { TEKA_ENV: "local", DATABASE_URL: "postgres://teka_app:x@example.org:5432/teka_dev", TEKA_EDITORIAL_CANONICAL_CONFIRM: CANONICAL_LOCAL_CONFIRMATION },
    ]) {
      bad({ TEKA_EDITORIAL_FEATURE: "canonical_local", ...env });
    }
  });

  it("the confirmation never opens anything by itself; every other value stays refused; the SQL class each mode requires", () => {
    bad({ TEKA_EDITORIAL_CANONICAL_CONFIRM: CANONICAL_LOCAL_CONFIRMATION, TEKA_ENV: "local", DATABASE_URL: dev });
    bad({ TEKA_EDITORIAL_FEATURE: "off", TEKA_EDITORIAL_CANONICAL_CONFIRM: CANONICAL_LOCAL_CONFIRMATION, TEKA_ENV: "local", DATABASE_URL: dev });
    bad({ TEKA_EDITORIAL_FEATURE: "fixture", TEKA_EDITORIAL_CANONICAL_CONFIRM: CANONICAL_LOCAL_CONFIRMATION, TEKA_ENV: "test", DATABASE_URL: disposable });
    for (const v of ["canonical", "rehearsal", "CANONICAL_LOCAL", "canonical_local ", "production"]) bad({ TEKA_EDITORIAL_FEATURE: v, TEKA_ENV: "local", DATABASE_URL: dev });
    expect([expectedPurposeClass("fixture"), expectedPurposeClass("canonical_rehearsal"), expectedPurposeClass("canonical_local")]).toEqual([
      "fictional_fixture",
      "canonical_rehearsal",
      "canonical_local",
    ]);
    // The application refuses a production TEKA_ENV outright (src/server/config/env.ts).
    expect(read("src/server/config/env.ts")).toContain('TEKA_ENV: z.enum(["local", "test", "ci"])');
  });
});

/* -------------------------------------------------------------------------- provenance */
describe("provenance helpers (src/shared/contracts/provenance.ts)", () => {
  it("reserved bracketed markers are detected (case, accents and inner spaces tolerated); the ordinary word « fictif » is not one", () => {
    for (const t of ["[FICTIF] titre", "x [fictif] y", "[ Fictif ]", "[ESSAI SYNTHÉTIQUE] a", "[essai synthétique]", "[ESSAI  SYNTHETIQUE]", "[Essai Synthétique]"]) expect([t, hasReservedMarker(t)]).toEqual([t, true]);
    for (const t of ["Un personnage fictif raconte", "FICTIF sans crochets", "fictive", "essai synthétique sans crochets", "[ESSAI]", "", null, undefined]) {
      expect([t, hasReservedMarker(t)]).toEqual([t, false]);
    }
    expect([hasReservedMarker("[ESSAI SYNTHÉTIQUE] x", true), hasReservedMarker("[FICTIF] x", true)]).toEqual([false, true]);
  });

  it("documents are scanned at every depth; the scope rule of each free text", () => {
    expect(documentHasReservedMarker({ a: [{ b: ["ok", "un [fictif] ici"] }] })).toBe(true);
    expect(documentHasReservedMarker({ a: [{ b: ["un personnage fictif"] }], n: 3, t: true, z: null })).toBe(false);
    expect(scopeTextIssue("canonical_rehearsal", `${REHEARSAL_PREFIX}ok`, true)).toBeNull();
    expect(scopeTextIssue("canonical_rehearsal", "sans mention", true)).toBe("rehearsal_label_required");
    expect(scopeTextIssue("canonical_rehearsal", `${REHEARSAL_PREFIX}[FICTIF] non`, true)).toBe("rehearsal_label_required");
    expect(scopeTextIssue("canonical_rehearsal", "note libre", false)).toBeNull();
    expect(scopeTextIssue("canonical_local", "Un personnage fictif", true)).toBeNull();
    expect(scopeTextIssue("canonical_local", `${REHEARSAL_PREFIX}non`, true)).toBe("reserved_marker");
    expect(scopeTextIssue("fictional_fixture", "[FICTIF] fixture rules stay SQL's", true)).toBeNull();
  });

  it("the manifest scope mirrors SQL teka_manifest_execution_scope (no guess for an invalid manifest); rehearsal titles", () => {
    expect(manifestScope({ contentOrigin: "fictional_fixture" })).toBe("fictional_fixture");
    expect(manifestScope({ contentOrigin: "fictional_fixture", executionScope: "fictional_fixture" })).toBeNull();
    expect(manifestScope({ contentOrigin: "canonical", executionScope: "canonical_local" })).toBe("canonical_local");
    expect(manifestScope({ contentOrigin: "canonical", executionScope: "canonical_rehearsal" })).toBe("canonical_rehearsal");
    for (const m of [{ contentOrigin: "canonical" }, { contentOrigin: "canonical", executionScope: "x" }, null, [], "m"]) expect(manifestScope(m)).toBeNull();
    expect([isRehearsalTitle(`${REHEARSAL_PREFIX}Guide`), isRehearsalTitle("Guide [ESSAI SYNTHÉTIQUE]"), isRehearsalTitle(null)]).toEqual([true, false, false]);
  });

  it("the TS patterns are the SQL patterns of migration 0022", () => {
    const sql = read(`${M}0022_editorial_canonical_readiness.sql`);
    expect(sql).toContain("coalesce(t, '') ~* '\\[\\s*fictif\\s*\\]'");
    expect(sql).toContain("coalesce(t, '') ~* '\\[\\s*(fictif|essai\\s+synth[éÉeE]tique)\\s*\\]'");
    expect(read("src/shared/contracts/provenance.ts")).toContain("/\\[\\s*(fictif|essai\\s+synth[éÉeE]tique)\\s*\\]/i");
    expect(sql).toContain("'^\\[ESSAI SYNTHÉTIQUE\\] '");
    expect(REHEARSAL_PREFIX).toBe("[ESSAI SYNTHÉTIQUE] ");
  });
});

/* ------------------------------------------------------------------- rehearsal builder */
describe("the separate synthetic rehearsal builder (tests/fixtures/editorial/rehearsal.ts) on all 426 slots", () => {
  const p = buildProjection({ competencies: read("docs/pedagogy/competencies.json"), calendar: read("docs/pedagogy/calendar_2026_2027.csv"), matrix: read("docs/pedagogy/COVERAGE_MATRIX_2026_2027.csv") });
  const tagsOf = (level: string, date: string): SlotTag[] =>
    p.lessonSlotTag.filter((t) => t.level === level && t.date === date).map((t) => ({ kind: t.kind, competencyId: t.competency_id, readinessCheck: t.readiness_check }));

  it("every slot: a contract-valid canonical-shaped lesson under teka-lesson-rules/2, labelled [ESSAI SYNTHÉTIQUE], never [FICTIF], no fixture notice", () => {
    let n = 0;
    for (const s of p.lessonSlot) {
      const l = rehearsalLesson(s.level, s.date, tagsOf(s.level, s.date));
      const k = `${s.level}:${s.date}`;
      expect([k, lessonContent.safeParse(l).success, validateLesson(l, tagsOf(s.level, s.date), { rules: LESSON_RULES_CONSOLIDATION })]).toEqual([k, true, []]);
      expect([k, l.contentOrigin, "fixtureNotice" in l, isRehearsalTitle(l.title), documentHasReservedMarker(l, true)]).toEqual([k, "canonical", false, true, false]);
      n++;
    }
    expect(n).toBe(426);
  });

  it("September 2026 is 22 PS + 22 GS guides; the asset and the decision texts carry the label", () => {
    const sept = p.lessonSlot.filter((s) => s.date.startsWith("2026-09"));
    expect([sept.filter((s) => s.level === "PS").length, sept.filter((s) => s.level === "GS").length]).toEqual([22, 22]);
    const a = rehearsalAsset();
    expect([a.altFr.startsWith(REHEARSAL_PREFIX), a.provenanceReference.startsWith(REHEARSAL_PREFIX), hasReservedMarker(a.altFr, true)]).toEqual([true, true, false]);
    expect(scopeTextIssue("canonical_rehearsal", REHEARSAL_OWNER_WORDS, true)).toBeNull();
    expect(scopeTextIssue("canonical_rehearsal", rehearsalDeclaration("pédagogique"), true)).toBeNull();
    // Genuine content would refuse the same texts: no promotion path.
    expect(scopeTextIssue("canonical_local", REHEARSAL_OWNER_WORDS, true)).toBe("reserved_marker");
  });

  it("the builder is FRESH: it neither imports nor strips the [FICTIF] fixture builder", () => {
    // Executable lines only (the documentation names what the builder never does).
    const src = read("tests/fixtures/editorial/rehearsal.ts")
      .split("\n")
      .filter((l) => !/^\s*(\/\/|\*|\/\*\*)/.test(l))
      .join("\n");
    expect(src).not.toMatch(/from "\.\/package"|syntheticLesson|fixtureNotice|FIXTURE_NOTICE/);
    expect(src).not.toContain("[FICTIF]");
  });
});

/* --------------------------------------------------------------------------- contracts */
describe("contracts", () => {
  const sha64 = "a".repeat(64);
  it("declarations and findings take an OPTIONAL attribution (ai_supervisory | human_self_attested); never a name or an actor", () => {
    const g = { manifestSha256: sha64, gate: "pedagogical", outcome: "pass", evidenceSha256: sha64, evidenceReference: "Rapport", declaration: "Déclaration" };
    expect(gateBody.safeParse(g).success).toBe(true);
    for (const attribution of ["ai_supervisory", "human_self_attested"]) expect(gateBody.safeParse({ ...g, attribution }).success).toBe(true);
    for (const attribution of ["synthetic_simulation", "computed_system", "human", null, ""]) expect([attribution, gateBody.safeParse({ ...g, attribution }).success]).toEqual([attribution, false]);
    for (const extra of [{ declarer: "x" }, { actorUserId: "x" }, { executionScope: "canonical_local" }]) expect(gateBody.safeParse({ ...g, ...extra }).success).toBe(false);
    const f = { manifestSha256: sha64, severity: "minor", category: "other", body: "Remarque" };
    expect([findingBody.safeParse(f).success, findingBody.safeParse({ ...f, attribution: "ai_supervisory" }).success, findingBody.safeParse({ ...f, attribution: "x" }).success]).toEqual([true, true, false]);
    // The decision body carries no kind, scope or hash binding: SQL decides them.
    expect(decisionBody.safeParse({ manifestSha256: sha64, decision: "accepted", acceptedScope: null, visibility: "hidden", ownerWords: "x", decisionKind: "owner_acceptance" }).success).toBe(false);
  });

  it("responses: the rehearsal kind is a known success shape; an unknown kind is not", () => {
    const d = { ownerDecisionId: "0b3a6c1e-5f8a-4c3e-9d7a-2b1c3d4e5f60", packageRevisionId: "0b3a6c1e-5f8a-4c3e-9d7a-2b1c3d4e5f61", manifestSha256: sha64, decision: "accepted", visibility: "family_app", publishedLessons: 44, operationId: null };
    for (const k of ["rehearsal_authorization", "owner_acceptance", "fixture_authorization"]) expect(decidedShape.safeParse({ ...d, decisionKind: k }).success).toBe(true);
    expect(decidedShape.safeParse({ ...d, decisionKind: "rehearsal" }).success).toBe(false);
    expect(gateDeclaredShape.safeParse({ packageRevisionId: d.packageRevisionId, gate: "media", outcome: "pass", method: "declared", attribution: "synthetic_simulation" }).success).toBe(true);
  });

  it("the drizzle schema's domains are the 0022 CHECK domains", () => {
    expect([...DECISION_KINDS]).toEqual(["owner_acceptance", "fixture_authorization", "rehearsal_authorization"]);
    expect([...ATTRIBUTIONS]).toEqual(["computed_system", "ai_supervisory", "human_self_attested", "synthetic_simulation"]);
    expect([...FINDING_ATTRIBUTIONS]).toEqual(["ai_supervisory", "human_self_attested", "synthetic_simulation"]);
  });
});

/* ------------------------------------------------------------------------ migration 0022 */
describe("forward migration 0022 (AUTHORED, NOT APPLIED: static review aids only)", () => {
  const sql = read(`${M}0022_editorial_canonical_readiness.sql`);
  const code = sql
    .split("\n")
    .filter((l) => !l.trimStart().startsWith("--"))
    .join("\n");
  const exec = code
    .split("\n")
    .filter((l) => !l.trimStart().startsWith("RAISE EXCEPTION"))
    .join("\n");
  const definition = (text: string, head: string) => {
    const start = text.indexOf(head);
    if (start < 0 || text.indexOf(head, start + 1) >= 0) throw new Error(`expected exactly one ${head}`);
    return text.slice(start, text.indexOf("\n$$;", start) + 4);
  };
  const flat = (s: string) => s.replace(/\s+/g, " ");

  it("the frozen history: 0000-0021 SQL and snapshots byte-identical (A pins), and the 22-entry journal prefix exact; 0022 appended once", () => {
    expect([sha(`${M}0020_editorial_lesson_rules_v2.sql`), sha(`${M}0021_editorial_lesson_rules_effective.sql`), sha(`${M}meta/0020_snapshot.json`), sha(`${M}meta/0021_snapshot.json`)]).toEqual([
      "0e3deab4b76673e9026018953f16554fbfe205d2e8f147849c9f9556a2227445",
      "0ac1b052f44787c6af654d52b364304e9ae54e4d029f51074b0e307b3ba665b8",
      "859c2fbc50ac1207f6b5471149eaf86d871e94d78f76bb305afaaa3130f5d84c",
      "61bc6b3461c7068e4a107c63d5eb326f2111d385f95941981e701699ab8b45d6",
    ]);
    const j = JSON.parse(read(`${M}meta/_journal.json`)) as { version: string; dialect: string; entries: { idx: number; version: string; when: number; tag: string; breakpoints: boolean }[] };
    // The exact 22-entry journal Root froze (sha 33d1ca56…) is this journal without its last entry.
    const prefix = JSON.stringify({ ...j, entries: j.entries.slice(0, 22) }, null, 2);
    expect(createHash("sha256").update(prefix).digest("hex")).toBe("33d1ca5613ee6049525295f417656cbc29ae42d46ac607817de571557f8794fb");
    expect(read(`${M}meta/_journal.json`).startsWith(prefix.slice(0, prefix.lastIndexOf("\n  ]")))).toBe(true);
    // OVH S3 appends exactly the reviewed forward 0023 after it (pinned in tests/unit/production-purpose.test.ts); V2
    // Phase 02 then exactly ONE additive 0024 (separate V2 schema; pinned exactly in the same file), V2 Phase 03 then
    // exactly ONE additive 0025_v2_pilot (separate schema teka_v2_pilot); nothing after it.
    expect(j.entries).toHaveLength(34);
    expect(j.entries[26]!.tag).toBe("0026_v2_release");
    expect(j.entries[27]!.tag).toBe("0027_v2_calendar_learning_days");
    expect(j.entries[28]!.tag).toBe("0028_v2_resume_and_history");
    expect(j.entries[29]!.tag).toBe("0029_v2_security_admin");
    expect(j.entries[30]!.tag).toBe("0030_v2_superadmin_console");
    expect(j.entries[31]!.tag).toBe("0031_v2_not_assessed");
    expect(j.entries[32]!.tag).toBe("0032_v2_pilot_programme");
    expect(j.entries[33]!.tag).toBe("0033_v2_programme_school_year");
    expect(j.entries[22]).toEqual({ idx: 22, version: "7", when: j.entries[22]!.when, tag: "0022_editorial_canonical_readiness", breakpoints: true });
    expect(j.entries[23]!.tag).toBe("0023_production_purpose");
    expect(j.entries[24]!.tag).toMatch(/^0024_[a-z0-9_]*v2[a-z0-9_]*$/);
    expect(j.entries[24]).toEqual({ idx: 24, version: "7", when: 1796336400000, tag: "0024_v2_foundations", breakpoints: true });
    expect(j.entries[25]).toEqual({ idx: 25, version: "7", when: j.entries[25]!.when, tag: "0025_v2_pilot", breakpoints: true });
    expect(j.entries[25]!.when).toBeGreaterThan(j.entries[24]!.when);
    // The 25-entry 0000-0024 journal (the Phase 02 accepted release) is a strict textual prefix of this journal.
    const prefix25 = JSON.stringify({ ...j, entries: j.entries.slice(0, 25) }, null, 2);
    expect(read(`${M}meta/_journal.json`).startsWith(prefix25.slice(0, prefix25.lastIndexOf("\n  ]")))).toBe(true);
    expect(j.entries[22]!.when).toBeGreaterThan(j.entries[21]!.when);
  });

  it("its snapshot is 0021's, chained to it, with exactly the drizzle deltas of section 1 (two nullable attribution columns, the nullable evidence_document, four CHECKs, two replaced owner_decision CHECKs)", () => {
    type Snap = { id: string; prevId: string; tables: Record<string, { columns: Record<string, unknown>; checkConstraints: Record<string, { name: string; value: string }> }> };
    const s21 = JSON.parse(read(`${M}meta/0021_snapshot.json`)) as Snap;
    const s22 = JSON.parse(read(`${M}meta/0022_snapshot.json`)) as Snap;
    expect([s22.prevId === s21.id, s22.id !== s21.id]).toEqual([true, true]);
    const expected = structuredClone(s21);
    const col = { name: "attribution", type: "text", primaryKey: false, notNull: false };
    expected.tables["public.editorial_finding"]!.columns.attribution = col;
    expected.tables["public.editorial_qa_gate"]!.columns.attribution = col;
    // Native05b (gate item 4): the stored review document of canonical-shaped declarations.
    expected.tables["public.editorial_qa_gate"]!.columns.evidence_document = { name: "evidence_document", type: "jsonb", primaryKey: false, notNull: false };
    const deltas = [
      ["public.editorial_finding", "editorial_finding_attribution_check"],
      ["public.editorial_qa_gate", "editorial_qa_gate_attribution_check"],
      ["public.editorial_qa_gate", "editorial_qa_gate_attribution_method"],
      ["public.editorial_qa_gate", "editorial_qa_gate_evidence_document"],
      ["public.owner_decision", "owner_decision_origin_pairing"],
      ["public.owner_decision", "owner_decision_kind_check"],
    ] as const;
    for (const [t, name] of deltas) {
      expected.tables[t]!.checkConstraints[name] = s22.tables[t]!.checkConstraints[name]!;
    }
    expect({ ...s22, id: null, prevId: null }).toEqual({ ...expected, id: null, prevId: null });
    // Every CHECK of the snapshot delta appears verbatim in the SQL.
    for (const [t, name] of deltas) {
      const c = s22.tables[t]!.checkConstraints[name]!;
      expect([name, sql.includes(`ADD CONSTRAINT "${name}" CHECK (${c.value});`)]).toEqual([name, true]);
    }
    expect(s22.tables["public.owner_decision"]!.checkConstraints.owner_decision_kind_check!.value).toContain("'rehearsal_authorization'");
  });

  it("statement inventory: new invoker functions, replaced invokers, replaced / re-created definers, triggers, grants, revokes and the 0019 SET ROLE mechanism; no role, membership, cluster or default-privilege change", () => {
    expect([...code.matchAll(/^CREATE FUNCTION public\.(\w+)\(/gm)].map((m) => m[1])).toEqual([
      "teka_database_purpose_seal_guard",
      "teka_database_purpose_immutable",
      "teka_database_purpose_class",
      "teka_manifest_execution_scope",
      "teka_editorial_marker",
      "teka_editorial_doc_marker",
      "teka_editorial_revision_scope_guard",
      "teka_editorial_lesson_scope_guard",
      "teka_editorial_decision_scope_guard",
      "teka_editorial_finding_scope_guard",
      "teka_editorial_text_scope_guard",
      "teka_editorial_declare_gate",
      "teka_editorial_record_finding",
    ]);
    expect([...code.matchAll(/^CREATE OR REPLACE FUNCTION public\.(\w+)\(/gm)].map((m) => m[1])).toEqual([
      "teka_lesson_revision_is_publishable",
      "teka_editorial_actor",
      "teka_editorial_previous_month_accepted",
      "teka_editorial_technical_report",
      "teka_editorial_review_evidence",
      "teka_editorial_decision_attested_at_commit",
      "teka_editorial_descriptor_guard",
      "teka_editorial_qa_gate_guard",
      "teka_editorial_visibility_guard",
      // Native05b (gate item 3): the bracketed canonical-label rule on the effective lesson paths.
      "teka_lesson_revision_guard",
      "teka_editorial_lesson_issues",
      "teka_editorial_create_package",
      "teka_editorial_import_revision",
      "teka_editorial_present",
      "teka_editorial_decide",
    ]);
    expect([...code.matchAll(/^DROP FUNCTION (.*);$/gm)].map((m) => m[1])).toEqual([
      "public.teka_editorial_declare_gate(uuid, text, text, text, text, text, text)",
      "public.teka_editorial_record_finding(uuid, text, text, text, text, date, smallint, text)",
    ]);
    expect([...code.matchAll(/^CREATE TRIGGER (\w+) /gm)].map((m) => m[1])).toEqual([
      "database_purpose_seal_guard",
      "database_purpose_immutable",
      "database_purpose_no_truncate",
      "package_revision_scope_guard",
      "lesson_revision_scope_guard",
      "owner_decision_scope_guard",
      "editorial_finding_scope_guard",
      "editorial_finding_resolution_scope_guard",
      "editorial_workflow_event_scope_guard",
      "editorial_publication_event_scope_guard",
    ]);
    expect([...code.matchAll(/^GRANT .*;$/gm)].map((m) => m[0])).toEqual([
      "GRANT EXECUTE ON FUNCTION public.teka_database_purpose_class(), public.teka_manifest_execution_scope(jsonb) TO teka_app, teka_authz, teka_editor;",
      "GRANT EXECUTE ON FUNCTION public.teka_editorial_marker(text, boolean), public.teka_editorial_doc_marker(jsonb, boolean) TO teka_editor;",
      "GRANT SELECT (id, purpose, database_name, system_identifier) ON public.database_purpose TO teka_app, teka_authz, teka_editor;",
      "GRANT CREATE ON SCHEMA public TO teka_editor;",
      "GRANT EXECUTE ON FUNCTION public.teka_editorial_declare_gate(uuid, text, text, text, text, text, text, text, text) TO teka_app;",
      "GRANT EXECUTE ON FUNCTION public.teka_editorial_record_finding(uuid, text, text, text, text, date, smallint, text, text) TO teka_app;",
    ]);
    expect([...code.matchAll(/^REVOKE .*;$/gm)].map((m) => m[0])).toEqual([
      "REVOKE ALL ON TABLE public.database_purpose FROM PUBLIC;",
      "REVOKE ALL ON FUNCTION public.teka_editorial_declare_gate(uuid, text, text, text, text, text, text, text, text) FROM PUBLIC;",
      "REVOKE ALL ON FUNCTION public.teka_editorial_record_finding(uuid, text, text, text, text, date, smallint, text, text) FROM PUBLIC;",
      "REVOKE CREATE ON SCHEMA public FROM teka_editor;",
    ]);
    expect(code).toMatch(/^REVOKE ALL ON FUNCTION public\.teka_database_purpose_seal_guard\(\),[\s\S]*?FROM PUBLIC;$/m);
    expect([...code.matchAll(/SET LOCAL ROLE|RESET ROLE/g)].map((m) => m[0])).toEqual(["SET LOCAL ROLE", "RESET ROLE"]);
    expect(exec).not.toMatch(/CREATE ROLE|ALTER ROLE|DROP ROLE|GRANT teka_|pg_monitor|BYPASSRLS|SUPERUSER|ALTER DEFAULT PRIVILEGES|OWNER TO|ON FUNCTION pg_catalog|ALTER SYSTEM|CREATE EXTENSION|current_setting\(/);
  });

  it("every SECURITY DEFINER is one of the six replaced / re-created editorial definers, created as teka_editor inside the SET ROLE block (thirteen stay thirteen)", () => {
    const setRole = code.indexOf("SET LOCAL ROLE teka_editor;");
    const reset = code.indexOf("RESET ROLE;");
    // The LANGUAGE line directly follows the (one- or two-line) signature of the SAME function.
    const definers = [...code.matchAll(/^CREATE (?:OR REPLACE )?FUNCTION public\.(\w+)\((?:[^\n]*\n){1,2}LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS \$\$/gm)];
    expect(definers.map((m) => m[1])).toEqual(["teka_editorial_create_package", "teka_editorial_import_revision", "teka_editorial_present", "teka_editorial_decide", "teka_editorial_declare_gate", "teka_editorial_record_finding"]);
    for (const m of definers) expect([m[1], m.index > setRole && m.index < reset]).toEqual([m[1], true]);
    expect([...exec.matchAll(/SECURITY DEFINER/g)]).toHaveLength(6);
    expect(code).toContain("IF bad <> 13 OR EXISTS");
    // The two re-created definers keep their argument lists and only add trailing OPTIONAL arguments
    // (declare_gate: attribution, and since Native05b the described work of a stored review document).
    expect(code).toMatch(
      /teka_editorial_declare_gate\(p_rev uuid, p_sha text, p_gate text, p_outcome text, p_evidence_sha text, p_reference text, p_declaration text,\s+p_attribution text DEFAULT NULL, p_work text DEFAULT NULL\) RETURNS jsonb/,
    );
    expect(code).toMatch(
      /teka_editorial_record_finding\(p_rev uuid, p_sha text, p_severity text, p_category text, p_level text, p_date date, p_activity smallint, p_body text,\s+p_attribution text DEFAULT NULL\) RETURNS jsonb/,
    );
  });

  it("the purpose: one immutable row, derived binding (name AND pg_control_system().system_identifier), fresh database only, no caller input but the purpose; a present-but-invalid row is CLOSED", () => {
    const seal = flat(definition(code, "CREATE FUNCTION public.teka_database_purpose_seal_guard()"));
    for (const k of [
      "NEW.database_name := pg_catalog.current_database();",
      "SELECT c.system_identifier::text INTO sysid FROM pg_catalog.pg_control_system() AS c;",
      "NEW.system_identifier := sysid;",
      "(NEW.purpose = 'canonical_local' AND NEW.database_name <> 'teka_dev')",
      "(NEW.purpose = 'canonical_rehearsal' AND NEW.database_name !~ '^teka_(test|e2e)_[a-z0-9_]{6,48}$')",
      "IN SHARE MODE;",
      "EXISTS (SELECT 1 FROM public.auth_user)",
      "EXISTS (SELECT 1 FROM public.staff_role_grant)",
      "EXISTS (SELECT 1 FROM public.owner_decision)",
      "EXISTS (SELECT 1 FROM public.audit_event)",
    ]) {
      expect([k.slice(0, 50), seal.includes(k)]).toEqual([k.slice(0, 50), true]);
    }
    expect(seal.indexOf("IN SHARE MODE;")).toBeLessThan(seal.indexOf("EXISTS (SELECT 1 FROM public.auth_user)"));
    const cls = flat(definition(code, "CREATE FUNCTION public.teka_database_purpose_class()"));
    expect(cls).toContain("RETURN CASE WHEN public.teka_is_disposable_database() THEN 'fictional_fixture' ELSE 'closed' END;");
    expect(cls).toContain("IF n <> 1 THEN RETURN 'closed';");
    expect(cls).toContain("p.database_name IS DISTINCT FROM pg_catalog.current_database() OR p.system_identifier IS DISTINCT FROM sysid THEN RETURN 'closed';");
    expect(cls).not.toMatch(/SECURITY DEFINER|current_setting|fictional_fixture' ELSE p/);
    expect(cls.match(/'fictional_fixture'/g)).toHaveLength(1); // the legacy class only when NO row exists
    expect(code).toContain("CREATE TRIGGER database_purpose_immutable BEFORE UPDATE OR DELETE ON public.database_purpose FOR EACH ROW EXECUTE FUNCTION public.teka_database_purpose_immutable();");
    expect(read("scripts/operator/seal-purpose-lib.ts")).toContain('"insert into public.database_purpose (id, purpose) values (1, $1)"');
  });

  it("availability: the 0018 body with ONLY the provenance condition replaced (kind + manifest scope + current class for each origin)", () => {
    const old = flat(definition(read(`${M}0018_editorial_roles_and_functions.sql`), "CREATE OR REPLACE FUNCTION public.teka_lesson_revision_is_publishable(rev uuid)"));
    const now = flat(definition(code, "CREATE OR REPLACE FUNCTION public.teka_lesson_revision_is_publishable(rev uuid)"));
    const oldLine = "AND ((l.content_origin = 'canonical' AND d.decision_kind = 'owner_acceptance') OR (l.content_origin = 'fictional_fixture' AND d.decision_kind = 'fixture_authorization' AND public.teka_is_disposable_database()))";
    const newLine =
      "AND ((l.content_origin = 'canonical' AND d.decision_kind = 'owner_acceptance' AND public.teka_manifest_execution_scope(pr.manifest) = 'canonical_local' AND public.teka_database_purpose_class() = 'canonical_local') OR (l.content_origin = 'canonical' AND d.decision_kind = 'rehearsal_authorization' AND public.teka_manifest_execution_scope(pr.manifest) = 'canonical_rehearsal' AND public.teka_database_purpose_class() = 'canonical_rehearsal') OR (l.content_origin = 'fictional_fixture' AND d.decision_kind = 'fixture_authorization' AND public.teka_manifest_execution_scope(pr.manifest) = 'fictional_fixture' AND public.teka_database_purpose_class() = 'fictional_fixture'))";
    expect([old.split(oldLine).length - 1, now.split(newLine).length - 1]).toEqual([1, 1]);
    expect(now.replace(newLine, oldLine)).toBe(old);
  });

  it("the actor helper: the 0018 body plus ONE closed-class refusal, after the context check and before the actor's facts (i.e. after every lock wait)", () => {
    // Both bodies as written in their files (comments included).
    const old = definition(read(`${M}0018_editorial_roles_and_functions.sql`), "CREATE FUNCTION public.teka_editorial_actor(");
    const now = definition(sql, "CREATE OR REPLACE FUNCTION public.teka_editorial_actor(").replace("CREATE OR REPLACE FUNCTION", "CREATE FUNCTION");
    const added =
      "  IF public.teka_database_purpose_class() NOT IN ('fictional_fixture', 'canonical_rehearsal', 'canonical_local') THEN\n    PERFORM public.teka_editorial_refuse('editorial_scope_closed');\n  END IF;\n";
    expect(now.split(added).length - 1).toBe(1);
    expect(now.replace(added, "")).toBe(old);
    expect(now.indexOf(added)).toBeGreaterThan(now.indexOf("PERFORM public.teka_editorial_refuse('editorial_unauthenticated');"));
    expect(now.indexOf(added)).toBeLessThan(now.indexOf("teka_editorial_session_facts"));
  });

  it("decisions: the kind comes from the manifest scope in a database of that class; rehearsal words labelled, genuine words free of markers; owner_acceptance and rehearsal_authorization attested at commit", () => {
    const decide = flat(definition(code, "CREATE OR REPLACE FUNCTION public.teka_editorial_decide("));
    expect(decide).toContain(
      "kind := CASE scope WHEN 'fictional_fixture' THEN 'fixture_authorization' WHEN 'canonical_rehearsal' THEN 'rehearsal_authorization' WHEN 'canonical_local' THEN 'owner_acceptance' END;",
    );
    expect(decide).toContain("IF kind IS NULL OR scope IS DISTINCT FROM public.teka_database_purpose_class() THEN PERFORM public.teka_editorial_refuse('editorial_scope_closed');");
    expect(decide).toContain("PERFORM public.teka_editorial_lock_actor(true);");
    expect(decide).toContain("FROM public.teka_editorial_actor(ARRAY['editorial_owner'], true);");
    const guard = flat(definition(code, "CREATE FUNCTION public.teka_editorial_decision_scope_guard()"));
    expect(guard).toContain("NEW.recorded_by_label !~ '^rehearsal:'");
    expect(guard).toContain("NEW.recorded_by_label ~ '^(fixture|rehearsal):'");
    const attested = flat(definition(code, "CREATE OR REPLACE FUNCTION public.teka_editorial_decision_attested_at_commit()"));
    expect(attested).toContain("NEW.decision_kind IN ('owner_acceptance', 'rehearsal_authorization')");
    // The 0012 refusal of an owner acceptance in a disposable database is NOT replaced (it fires first).
    expect(code).not.toContain("teka_owner_decision_guard");
    const prev = flat(definition(code, "CREATE OR REPLACE FUNCTION public.teka_editorial_previous_month_accepted("));
    expect(prev).toContain("AND d.decision_kind = want_kind AND public.teka_manifest_execution_scope(lr.manifest) = want_scope");
  });

  it("import: the 0021 rules wiring is kept (constant rules/2, one five-argument call, stamped), plus the class origin and executionScope for canonical manifests only", () => {
    const imp = definition(code, "CREATE OR REPLACE FUNCTION public.teka_editorial_import_revision(");
    expect(imp).toContain("rules constant text := 'teka-lesson-rules/2';");
    expect([...imp.matchAll(/teka_editorial_lesson_issues\(/g)]).toHaveLength(1);
    expect(imp).toContain("public.teka_editorial_lesson_issues(l, pkg.curriculum_revision_id, l->>'level', (l->>'date')::date, rules)");
    expect(imp).toContain("'lessonRules', rules,");
    expect(imp).toContain("|| CASE WHEN origin = 'canonical' THEN pg_catalog.jsonb_build_object('executionScope', cls) ELSE '{}'::jsonb END;");
    expect(imp).not.toContain("editorial_canonical_import_refused");
    expect(imp).toContain("PERFORM public.teka_editorial_refuse('editorial_rehearsal_label_required');");
    expect(imp).toContain("PERFORM public.teka_editorial_refuse('editorial_reserved_marker');");
  });

  it("attribution: synthetic scopes FORCE synthetic_simulation; canonical_local requires a stated attribution; computed gates are computed_system; the evidence digest includes it (version 2)", () => {
    const qa = flat(definition(code, "CREATE OR REPLACE FUNCTION public.teka_editorial_qa_gate_guard()"));
    expect(qa).toContain("IF scope IN ('fictional_fixture', 'canonical_rehearsal') THEN");
    expect(qa).toContain("NEW.attribution := 'synthetic_simulation';");
    expect(qa).toContain("NEW.attribution := 'computed_system';");
    expect(qa).toContain("IF NEW.attribution IS NULL OR NEW.attribution NOT IN ('ai_supervisory', 'human_self_attested') THEN");
    // The method-domain branch of the 0018 guard is kept, last.
    expect(qa).toContain("RAISE EXCEPTION 'a QA gate method is computed or declared' USING ERRCODE = '23514', CONSTRAINT = 'editorial_qa_gate_method_check';");
    const ev = flat(definition(code, "CREATE OR REPLACE FUNCTION public.teka_editorial_review_evidence("));
    expect(ev).toContain("'schema', 'teka-review-evidence/2'");
    expect([...ev.matchAll(/'attribution', /g)]).toHaveLength(2);
    const dg = flat(definition(code, "CREATE FUNCTION public.teka_editorial_declare_gate("));
    expect(dg).toContain("IF p_attribution IS NULL THEN PERFORM public.teka_editorial_refuse('editorial_attribution_required');");
    expect(dg).not.toMatch(/p_user|p_actor|p_declarer|p_name/);
  });
});

/* ------------------------------------------------------------------ application wiring */
describe("application wiring: the SQL class of THIS database, per request", () => {
  it("routes and pages require the mode's SQL class before any editorial read or action; no environment value is authoritative", () => {
    const routes = read("src/server/editorial/routes.ts");
    expect(routes).toContain("const scope = await svc.purposeClass(ctx.tx);");
    expect(routes).toContain("if (scope !== expected) {");
    expect(routes.indexOf("svc.purposeClass(ctx.tx)")).toBeLessThan(routes.indexOf("svc.editorialRoles(ctx.tx)"));
    expect(routes).not.toContain("disposableDatabase");
    const pages = read("src/server/pages/editorial.ts");
    expect(pages).toContain("if ((await purposeClass(tx)) !== scope) return { kind: \"closed\" } as const;");
    expect(pages.indexOf("purposeClass(tx)")).toBeLessThan(pages.indexOf("editorialRoles(tx)"));
    const svc = read("src/server/editorial/service.ts");
    expect(svc).toContain("select public.teka_database_purpose_class() as c");
    // A schema before 0022 has no purpose at all: the exact Phase 3D rule, never a canonical class.
    expect(svc).toContain("to_regprocedure('public.teka_database_purpose_class()') is not null");
    expect(svc).toMatch(/return r\.rows\[0\]\?\.d === true \? "fictional_fixture" : "closed";/);
    // The scope never comes from a request body; validateLesson keeps the constant rules/2 (A pin).
    expect(svc).not.toMatch(/b\.scope|body\.scope|b\.executionScope|body\.executionScope/);
    expect(svc).toContain("{ rules: LESSON_RULES_CONSOLIDATION }");
  });

  it("cookies: the fixed teka3e namespace (attributes unchanged)", () => {
    expect(read("src/server/config/cookies.ts")).toContain('export const COOKIE_PREFIX = "teka3e";');
  });
});

/* ------------------------------------------------------------------- operator commands */
describe("operator commands (pure validation and static order)", () => {
  const base: EditorialProvisionInput = { migratorUrl: "x", email: "Owner@Exemple.test ", role: "editorial_owner", reason: "Accès propriétaire", operator: "op", execute: false };

  it("the editorial provisioner: editorial roles only (never Superadmin), bounded reason / operator, execute needs the re-typed address and the EXACT participation statement", () => {
    expect(validateEditorialProvisionInput(base)).toMatchObject({ email: "owner@exemple.test", role: "editorial_owner" });
    expect(validateEditorialProvisionInput({ ...base, role: "pedagogical_admin" }).role).toBe("pedagogical_admin");
    const code = (i: EditorialProvisionInput) => {
      try {
        validateEditorialProvisionInput(i);
        return "ok";
      } catch (e) {
        return e instanceof EditorialProvisionRefused ? e.code : "error";
      }
    };
    expect(code({ ...base, role: "superadmin" })).toBe("role_not_provisionable");
    expect(code({ ...base, role: "owner" })).toBe("role_not_provisionable");
    expect(code({ ...base, email: "a b@c.test" })).toBe("invalid_address");
    expect(code({ ...base, reason: " " })).toBe("reason_required");
    expect(code({ ...base, operator: "x".repeat(121) })).toBe("operator_required");
    expect(code({ ...base, execute: true })).toBe("confirmation_mismatch");
    expect(code({ ...base, execute: true, confirm: "owner@exemple.test" })).toBe("participation_not_attested");
    expect(code({ ...base, execute: true, confirm: "owner@exemple.test", participation: `${PARTICIPATION_STATEMENT} ` })).toBe("participation_not_attested");
    expect(code({ ...base, execute: true, confirm: "OWNER@exemple.test", participation: PARTICIPATION_STATEMENT })).toBe("ok");
  });

  it("the editorial provisioner is adult-first, purpose-checked, writes no address, creates no account / password / factor; its CLI is TTY-only with no address argument", () => {
    const lib = read("scripts/operator/provision-editorial-lib.ts");
    const libCode = lib
      .split("\n")
      .filter((l) => !/^\s*(\/\/|\*|\/\*\*)/.test(l))
      .join("\n");
    expect(lib.indexOf("from auth_user where email = ${email} for update")).toBeLessThan(lib.indexOf("select id from staff_guard where id = 1 for update"));
    expect(libCode.indexOf("select public.teka_database_purpose_class() as c")).toBeLessThan(libCode.indexOf("for update"));
    expect(libCode).not.toMatch(/insert into (auth_user|auth_account|auth_two_factor|auth_session|auth_step_up)|password|totp|secret/i);
    expect(lib).toContain('action: "staff.editorial_role.provisioned"');
    const audit = lib.slice(lib.indexOf("tx.insert(schema.auditEvent)"), lib.indexOf("update staff_guard set updated_at"));
    expect(audit).not.toMatch(/email/);
    const cli = read("scripts/operator/provision-editorial.ts");
    expect(cli).toContain("if (!process.stdin.isTTY || !process.stdout.isTTY)");
    expect(cli).not.toMatch(/email: \{ type|confirm: \{ type/);
    expect(cli).not.toMatch(/console\.\w+\([^)]*email/);
  });

  it("Phase 3E correction of the legacy provisioner: adult row FIRST, then staff_guard; scope unchanged (.test, Superadmin only)", () => {
    const lib = read("scripts/operator/provision-lib.ts");
    expect(lib.indexOf('.for("update");')).toBeLessThan(lib.indexOf("from(schema.staffGuard)"));
    expect(lib.indexOf(".from(schema.authUser)")).toBeLessThan(lib.indexOf("from(schema.staffGuard)"));
    expect(lib).toContain('if (input.role !== "superadmin") throw new ProvisionRefused("role_not_provisionable"');
    expect(lib).toContain('if (!/^[^\\s@]+@[^\\s@]+\\.test$/.test(email)) throw new ProvisionRefused("not_fictional"');
  });

  it("the seal: the SQL pairing, mirrored (canonical_local = teka_dev; canonical_rehearsal = strictly disposable); canonical_local CLI needs a TTY and the typed name", () => {
    expect(checkSealTarget("canonical_local", "teka_dev")).toBe("canonical_local");
    expect(checkSealTarget("canonical_rehearsal", "teka_e2e_editorial_rehearsal")).toBe("canonical_rehearsal");
    for (const [p, d] of [
      ["canonical_local", "teka_ci"],
      ["canonical_local", "teka_test_abcdef"],
      ["canonical_rehearsal", "teka_dev"],
      ["canonical_rehearsal", "teka_ci"],
      ["fictional_fixture", "teka_test_abcdef"],
      ["closed", "teka_dev"],
    ] as const) {
      expect(() => checkSealTarget(p, d)).toThrow(SealRefused);
    }
    const cli = read("scripts/operator/seal-purpose.ts");
    expect(cli).toContain('if (values.execute && values.purpose === "canonical_local") {');
    expect(cli).toContain("if (!process.stdin.isTTY || !process.stdout.isTTY) throw new SealRefused(\"tty_required\"");
  });
});

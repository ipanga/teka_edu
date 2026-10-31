/**
 * Phase 3E Native05b correction gate (root-native05b-draft-gate.md items 1-9): PURE behaviour of the
 * corrected source and STATIC review aids of the amended, still NEVER-EXECUTED migration 0022 (its
 * text is read here, never run). The runtime cases are PREPARED in
 * tests/integration/editorial-canonical.test.ts and operator-provisioning.test.ts and in the
 * rehearsal E2E; none of them is claimed to have run.
 *
 *   1. the schema generation is read before the class: a partial / damaged new schema is CLOSED,
 *      only a demonstrably pre-0022 schema keeps the Phase 3D rule;
 *   2. the seal refuses supplied or copied binding values (never re-binds);
 *   3. the reserved BRACKETED marker policy on the effective rules/2 Node + SQL path and the
 *      descriptor guard (ordinary « FICTIF » allowed in any case; v1 history unchanged);
 *   4. canonical-shaped declarations: no typed digest; the stored, server-hashed review document;
 *   5. the overview's ACTUAL observation priorities (consolidation and focus-only guides);
 *   6. operator failures redacted (sentinels never reach the output) and masked address entry;
 *   7. a truthful seal dry run, no false "already sealed" success, synthetic rehearsal participation;
 *   9. documentation facts (Mailpit-only delivery, zsh-safe commands, host-separated cookies).
 */
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import path from "node:path";
import { PassThrough, Writable } from "node:stream";
import { parseArgs } from "node:util";
import { DrizzleQueryError } from "drizzle-orm/errors";
import { PgDialect } from "drizzle-orm/pg-core";
import { describe, expect, it } from "vitest";
import { EDITORIAL_PROVISION_MESSAGES, EditorialProvisionRefused, provisionRefusalCode } from "../../scripts/operator/provision-editorial-lib";
import { safeFailureLine, sqlStateOf } from "../../scripts/operator/safe-output";
import { SEAL_EMPTY_TABLES, SEAL_MESSAGES, sealBlockers, sealRefusalCode } from "../../scripts/operator/seal-purpose-lib";
import { askAll, InputCancelled } from "../../scripts/operator/tty";
import { buildProjection } from "@/server/curriculum/build";
import type { ContextTx } from "@/server/db/context";
import { LocalGuardError } from "@/server/config/local-guards";
import { purposeClass, purposeLookup, type PurposeSchemaFacts } from "@/server/editorial/service";
import { buildReviewOverview, reviewDocumentOf, type OverviewTag } from "@/server/editorial/views";
import { gateBody, reviewedGateBody } from "@/shared/contracts/editorial";
import { LESSON_RULES_CONSOLIDATION, LESSON_RULES_LEGACY, lessonContent, validateLesson, type LessonContent, type SlotTag } from "@/shared/contracts/lesson";
import { documentHasReservedMarker, REHEARSAL_PREFIX, scopeTextIssue } from "@/shared/contracts/provenance";
import { rehearsalAsset, rehearsalLesson } from "../fixtures/editorial/rehearsal";

const ROOT = path.resolve(import.meta.dirname, "../..");
const read = (p: string) => readFileSync(path.join(ROOT, p), "utf8");
const M = "src/server/db/migrations/";
const SQL0022 = read(`${M}0022_editorial_canonical_readiness.sql`);
const code0022 = SQL0022.split("\n")
  .filter((l) => !l.trimStart().startsWith("--"))
  .join("\n");
const definition = (text: string, head: string) => {
  const start = text.indexOf(head);
  if (start < 0 || text.indexOf(head, start + 1) >= 0) throw new Error(`expected exactly one ${head}`);
  return text.slice(start, text.indexOf("\n$$;", start) + 4);
};
const flat = (s: string) => s.replace(/\s+/g, " ");

const p = buildProjection({ competencies: read("docs/pedagogy/competencies.json"), calendar: read("docs/pedagogy/calendar_2026_2027.csv"), matrix: read("docs/pedagogy/COVERAGE_MATRIX_2026_2027.csv") });
const tagsOf = (level: string, date: string): SlotTag[] =>
  p.lessonSlotTag.filter((t) => t.level === level && t.date === date).map((t) => ({ kind: t.kind, competencyId: t.competency_id, readinessCheck: t.readiness_check }));
const lessonOf = (level: "PS" | "GS", date: string) => rehearsalLesson(level, date, tagsOf(level, date));

/* ------------------------------------------------------------------------------- item 1 */
describe("item 1: the schema generation is read BEFORE the class; a partial new schema is closed", () => {
  const NONE: PurposeSchemaFacts = { classHelper: false, purposeTable: false, scopeHelper: false, markerHelper: false, newGateColumns: false };
  const ALL: PurposeSchemaFacts = { classHelper: true, purposeTable: true, scopeHelper: true, markerHelper: true, newGateColumns: true };

  it("purposeLookup: complete 0022 pair = ask SQL; NO 0022 object at all = the Phase 3D rule; anything in between = closed", () => {
    expect(purposeLookup(ALL)).toBe("class");
    expect(purposeLookup(NONE)).toBe("legacy");
    for (const k of Object.keys(NONE) as (keyof PurposeSchemaFacts)[]) {
      // One 0022 object present on an otherwise old schema (e.g. a purpose table without its helper): closed.
      expect([k, purposeLookup({ ...NONE, [k]: true })]).toEqual([k, "closed"]);
    }
    // The class helper without the table it reads, or the table without the helper: closed (never fixture).
    expect(purposeLookup({ ...ALL, classHelper: false })).toBe("closed");
    expect(purposeLookup({ ...ALL, purposeTable: false })).toBe("closed");
    expect(purposeLookup({ ...NONE, classHelper: true, purposeTable: true })).toBe("class");
  });

  /** A fake request transaction answering each statement in turn; records the SQL text it received. */
  function fakeTx(answers: Record<string, unknown>[][]): { tx: ContextTx; seen: string[] } {
    const dialect = new PgDialect();
    const seen: string[] = [];
    const tx = {
      execute: (q: Parameters<PgDialect["sqlToQuery"]>[0]) => {
        seen.push(dialect.sqlToQuery(q).sql);
        return Promise.resolve({ rows: answers.shift() ?? [] });
      },
    } as unknown as ContextTx;
    return { tx, seen };
  }
  const facts = (f: Partial<{ c: boolean; t: boolean; s: boolean; m: boolean; g: boolean }>) => [{ c: false, t: false, s: false, m: false, g: false, ...f }];

  it("purposeClass: a genuine pre-0022 prefix keeps the exact Phase 3D rule (fixture iff disposable) and never calls an absent function", async () => {
    for (const [d, want] of [
      [true, "fictional_fixture"],
      [false, "closed"],
    ] as const) {
      const { tx, seen } = fakeTx([facts({}), [{ d }]]);
      expect(await purposeClass(tx)).toBe(want);
      expect(seen).toHaveLength(2);
      expect(seen[0]).toContain("to_regprocedure('public.teka_database_purpose_class()')");
      expect(seen[0]).toContain("to_regclass('public.database_purpose')");
      expect(seen[1]).toContain("public.teka_is_disposable_database()");
      expect(seen.join("\n")).not.toContain("select public.teka_database_purpose_class()");
    }
  });

  it("purposeClass: present new-schema evidence with a missing helper or table is CLOSED, with no legacy fallback query at all", async () => {
    for (const f of [{ t: true }, { c: true }, { s: true }, { m: true }, { g: true }, { t: true, s: true, m: true, g: true }, { c: true, s: true, m: true, g: true }]) {
      const { tx, seen } = fakeTx([facts(f), [{ d: true }]]);
      expect([JSON.stringify(f), await purposeClass(tx)]).toEqual([JSON.stringify(f), "closed"]);
      expect(seen).toHaveLength(1); // the disposable-name fallback is never consulted
    }
    const empty = fakeTx([[]]);
    expect(await purposeClass(empty.tx)).toBe("closed");
  });

  it("purposeClass: the complete pair asks SQL; only the three known classes pass, anything else is closed", async () => {
    for (const [c, want] of [
      ["canonical_rehearsal", "canonical_rehearsal"],
      ["canonical_local", "canonical_local"],
      ["fictional_fixture", "fictional_fixture"],
      ["closed", "closed"],
      ["something", "closed"],
      [null, "closed"],
    ] as const) {
      const { tx, seen } = fakeTx([facts({ c: true, t: true, s: true, m: true, g: true }), [{ c }]]);
      expect([c, await purposeClass(tx)]).toEqual([c, want]);
      expect(seen[1]).toContain("select public.teka_database_purpose_class() as c");
    }
  });

  it("the facts come from the catalog only: no grant, journal or table privilege is added for this check", () => {
    const svc = read("src/server/editorial/service.ts");
    const block = svc.slice(svc.indexOf("export async function purposeClass("), svc.indexOf("/** A scope-rule refusal"));
    expect(block).toContain("pg_catalog.pg_attribute");
    expect(block).not.toMatch(/__drizzle_migrations|drizzle\.|information_schema|catch\s*\(/);
    expect(code0022).not.toMatch(/GRANT [^;]*(pg_catalog\.|__drizzle|drizzle\.)/);
  });
});

/* ------------------------------------------------------------------------------- item 2 */
describe("item 2: the seal names only (id, purpose); a supplied or copied binding is refused, never re-bound", () => {
  const seal = flat(definition(code0022, "CREATE FUNCTION public.teka_database_purpose_seal_guard()"));
  it("the refusal comes BEFORE any value is derived; no assignment can overwrite a caller value", () => {
    const refuse =
      "IF NEW.database_name IS NOT NULL OR NEW.system_identifier IS NOT NULL OR NEW.curriculum_revision_id IS NOT NULL OR NEW.sealed_by IS NOT NULL OR NEW.sealed_at IS NOT NULL THEN RAISE EXCEPTION";
    expect(seal).toContain(refuse);
    expect(seal).toContain("CONSTRAINT = 'database_purpose_seal_binding'");
    expect(seal.indexOf(refuse)).toBeLessThan(seal.indexOf("NEW.database_name := pg_catalog.current_database();"));
    expect(seal.indexOf(refuse)).toBeLessThan(seal.indexOf("LOCK TABLE"));
    // The operator INSERT names ONLY (id, purpose).
    expect(read("scripts/operator/seal-purpose-lib.ts")).toContain('"insert into public.database_purpose (id, purpose) values (1, $1)"');
  });
  it("restore bounds are stated, not overclaimed (header): trigger-off restore keeps the original binding; same name + cluster and whole-cluster copies stay valid; trusted operators are outside the boundary", () => {
    // The header prose without its "-- " comment prefixes (sentences wrap across lines).
    const head = flat(SQL0022.slice(0, SQL0022.indexOf("-- 0. Preconditions")).replace(/^-- ?/gm, ""));
    expect(head).toContain("a physical copy of the whole cluster, keep a valid binding");
    expect(head).toContain("a logical restore under the SAME name into the SAME cluster");
    expect(head).toContain("the trusted migrator (table owner) and a superuser can disable triggers and write any row");
  });
});

/* ------------------------------------------------------------------------------- item 3 */
describe("item 3: the reserved BRACKETED marker policy on the effective rules/2 path (Node and SQL) and the descriptor guard", () => {
  const V2 = { rules: LESSON_RULES_CONSOLIDATION } as const;
  const V1 = { rules: LESSON_RULES_LEGACY } as const;
  const ordinary = ["Le loup FICTIF de la forêt", "LE PERSONNAGE FICTIF", "Un ami fictif", "Fictif ou réel ?", "FICTIVE et FICTIF"];

  it("complete valid canonical lessons: an ordinary « fictif » in any case passes rules/2 on ALL 426 slots, in the title and every other text", () => {
    let n = 0;
    for (const s of p.lessonSlot) {
      const base = lessonOf(s.level, s.date);
      const word = ordinary[n % ordinary.length]!;
      const l: LessonContent = { ...base, title: `${REHEARSAL_PREFIX}${word}`, childSentence: `${word} : on joue.`, goals: [{ fr: `Jouer avec un personnage ${word}` }] };
      expect([s.level, s.date, lessonContent.safeParse(l).success, validateLesson(l, tagsOf(s.level, s.date), V2), documentHasReservedMarker(l, true)]).toEqual([s.level, s.date, true, [], false]);
      n++;
    }
    expect(n).toBe(426);
  });

  it("the reserved marker stays refused: bracketed [FICTIF] in the title (any case, inner spaces) or a fixture notice; nested markers are the scope guard's (every string)", () => {
    const ps = lessonOf("PS", "2026-09-21");
    for (const title of ["[FICTIF] Guide", "Guide [fictif]", "Guide [ Fictif ]", `${REHEARSAL_PREFIX}[FICTIF] x`]) {
      expect([title, validateLesson({ ...ps, title }, tagsOf("PS", "2026-09-21"), V2)]).toEqual([title, ["canonical_fixture_label"]]);
    }
    expect(validateLesson({ ...ps, fixtureNotice: "x" }, tagsOf("PS", "2026-09-21"), V2)).toEqual(["canonical_fixture_label"]);
    // A marker deeper in the document is not the TITLE rule: the scope rules (service + 0022 guards) refuse it.
    const nested = { ...ps, activities: ps.activities.map((a, i) => (i === 1 ? { ...a, steps: ["Étape [ FICTIF ]"] } : a)) };
    expect(validateLesson(nested, tagsOf("PS", "2026-09-21"), V2)).toEqual([]);
    expect([documentHasReservedMarker(nested, true), documentHasReservedMarker(nested)]).toEqual([true, true]);
    expect(documentHasReservedMarker({ ...ps, title: `${REHEARSAL_PREFIX}Guide` }, true)).toBe(false);
  });

  it("rules/1 (frozen history) is UNCHANGED: any uppercase FICTIF in a canonical title is still its canonical_fixture_label", () => {
    const ps = lessonOf("PS", "2026-09-22");
    const v1 = validateLesson({ ...ps, title: "Le loup FICTIF" }, tagsOf("PS", "2026-09-22"), V1);
    expect(v1).toContain("canonical_fixture_label");
    expect(validateLesson({ ...ps, title: "Le loup fictif" }, tagsOf("PS", "2026-09-22"), V1)).not.toContain("canonical_fixture_label");
  });

  it("rules/2 priority and multiplicity controls are unchanged by the label rule (consolidation slots)", () => {
    const ps = lessonOf("PS", "2026-09-21");
    const t = { ...ps, title: `${REHEARSAL_PREFIX}Le loup FICTIF` };
    expect(validateLesson({ ...t, observation: [] }, tagsOf("PS", "2026-09-21"), V2)).toContain("observation_count");
    expect(validateLesson({ ...t, observation: [t.observation[0]!, t.observation[0]!] }, tagsOf("PS", "2026-09-21"), V2)).toContain("observation_duplicate");
    expect(validateLesson({ ...t, embeddedRevision: [...t.embeddedRevision, t.embeddedRevision[0]!] }, tagsOf("PS", "2026-09-21"), V2)).toEqual(["embedded_revision_not_one_per_review"]);
  });

  it("descriptor metadata and free texts: ordinary words allowed, the bracketed markers refused, the rehearsal label still required", () => {
    const a = rehearsalAsset();
    expect(scopeTextIssue("canonical_rehearsal", `${REHEARSAL_PREFIX}Un loup FICTIF dessiné`, true)).toBeNull();
    expect(scopeTextIssue("canonical_rehearsal", `${a.altFr} [FICTIF]`, true)).toBe("rehearsal_label_required");
    expect(scopeTextIssue("canonical_local", "Illustration d’un loup FICTIF", true)).toBeNull();
    expect(scopeTextIssue("canonical_local", "Licence [ESSAI SYNTHÉTIQUE]", false)).toBe("reserved_marker");
    expect(scopeTextIssue("canonical_local", "Licence [fictif]", false)).toBe("reserved_marker");
  });

  it("SQL 4k = the frozen 0020 rules/2 body with ONLY the bracketed canonical-label delta (multiplicity, observation and v1 call unchanged)", () => {
    const old = definition(read(`${M}0020_editorial_lesson_rules_v2.sql`), "CREATE FUNCTION public.teka_editorial_lesson_issues(c jsonb, crev text, lvl text, d date, rules text)");
    const now = definition(SQL0022, "CREATE OR REPLACE FUNCTION public.teka_editorial_lesson_issues(c jsonb, crev text, lvl text, d date, rules text)").replace("CREATE OR REPLACE FUNCTION", "CREATE FUNCTION");
    const oldPart = "  -- Every legacy issue except its observation-membership result.\n  issues := pg_catalog.array_remove(legacy, 'observation_not_planned');\n";
    const newPart =
      "  -- Every legacy issue except its observation-membership result and its broad canonical label\n  -- result (both re-decided below).\n  issues := pg_catalog.array_remove(pg_catalog.array_remove(legacy, 'observation_not_planned'), 'canonical_fixture_label');\n  IF c->>'contentOrigin' IS DISTINCT FROM 'fictional_fixture' AND (coalesce(c->>'title', '') ~* '\\[\\s*fictif\\s*\\]' OR c ? 'fixtureNotice') THEN\n    issues := issues || 'canonical_fixture_label'::text;\n  END IF;\n";
    expect([old.split(oldPart).length - 1, now.split(newPart).length - 1]).toEqual([1, 1]);
    expect(now.replace(newPart, oldPart)).toBe(old);
    // The frozen four-argument rules/1 helper is NOT replaced (historical control).
    expect(code0022).not.toMatch(/FUNCTION public\.teka_editorial_lesson_issues\(c jsonb, crev text, lvl text, d date\)/);
  });

  it("SQL 4j = the 0012 lesson-revision guard with ONLY its canonical label line replaced (fixture branch unchanged)", () => {
    const old = definition(read(`${M}0012_learning_rls_and_invariants.sql`), "CREATE FUNCTION public.teka_lesson_revision_guard()");
    const now = definition(SQL0022, "CREATE OR REPLACE FUNCTION public.teka_lesson_revision_guard()").replace("CREATE OR REPLACE FUNCTION", "CREATE FUNCTION");
    const oldLine = "  ELSIF NEW.content->>'title' ~ 'FICTIF' OR NEW.content ? 'fixtureNotice' THEN\n";
    const newLine = "  ELSIF coalesce(NEW.content->>'title', '') ~* '\\[\\s*fictif\\s*\\]' OR NEW.content ? 'fixtureNotice' THEN\n";
    expect([old.split(oldLine).length - 1, now.split(newLine).length - 1]).toEqual([1, 1]);
    expect(now.replace(newLine, oldLine)).toBe(old);
  });

  it("the descriptor guard no longer refuses an unbracketed FICTIF; it refuses the bracketed fixture marker in alt text, provenance and licence", () => {
    const g = flat(definition(code0022, "CREATE OR REPLACE FUNCTION public.teka_editorial_descriptor_guard()"));
    expect(g).not.toMatch(/~ 'FICTIF'/);
    expect(g).toContain(
      "IF public.teka_editorial_marker(NEW.alt_fr, true) OR public.teka_editorial_marker(NEW.provenance_reference, true) OR public.teka_editorial_marker(NEW.licence, true) THEN RAISE EXCEPTION 'canonical content never carries the fixture label'",
    );
    // The fixture branch keeps its exact 0018 label rule; the rehearsal label stays required.
    expect(g).toContain("IF NEW.alt_fr !~ '^\\[FICTIF\\] ' OR NEW.provenance_reference !~ '^\\[FICTIF\\] ' THEN");
    expect(g).toContain("IF NEW.alt_fr !~ '^\\[ESSAI SYNTHÉTIQUE\\] ' OR NEW.provenance_reference !~ '^\\[ESSAI SYNTHÉTIQUE\\] ' THEN");
    // Node mirrors SQL: lesson.ts uses the shared bracketed helper for rules/2 only.
    expect(read("src/shared/contracts/lesson.ts")).toContain('(exact ? hasReservedMarker(content.title, true) : content.title.includes("FICTIF"))');
  });
});

/* ------------------------------------------------------------------------------- item 4 */
describe("item 4: canonical-shaped declarations store a server-built, server-hashed review document; no typed digest", () => {
  const sha64 = "a".repeat(64);
  const reviewed = { manifestSha256: sha64, gate: "pedagogical", outcome: "pass", declaration: "Déclaration", work: "Relecture des 44 guides." };

  it("request contracts: the reviewed body has NO digest, declarer, actor, scope or document field; the fixture body keeps its legacy citation", () => {
    expect(reviewedGateBody.safeParse(reviewed).success).toBe(true);
    expect(reviewedGateBody.safeParse({ ...reviewed, externalReference: null, attribution: "human_self_attested" }).success).toBe(true);
    expect(reviewedGateBody.safeParse({ ...reviewed, externalReference: "Rapport de supervision" }).success).toBe(true);
    for (const extra of [{ evidenceSha256: sha64 }, { evidenceReference: "x" }, { declarer: "x" }, { actorUserId: "x" }, { executionScope: "canonical_local" }, { evidenceDocument: {} }, { digest: sha64 }]) {
      expect([Object.keys(extra)[0], reviewedGateBody.safeParse({ ...reviewed, ...extra }).success]).toEqual([Object.keys(extra)[0], false]);
    }
    expect(reviewedGateBody.safeParse({ ...reviewed, work: " " }).success).toBe(false);
    expect(reviewedGateBody.safeParse({ ...reviewed, attribution: "synthetic_simulation" }).success).toBe(false);
    // The legacy fixture body is unchanged (it still requires the external citation and refuses `work`).
    const legacy = { manifestSha256: sha64, gate: "media", outcome: "pass", evidenceSha256: sha64, evidenceReference: "Rapport", declaration: "[FICTIF] D" };
    expect([gateBody.safeParse(legacy).success, gateBody.safeParse({ ...legacy, work: "x" }).success, gateBody.safeParse({ ...reviewed }).success]).toEqual([true, false, false]);
  });

  it("the route chooses the strict body from the MODE's scope; the service sends no digest for canonical scopes and refuses a mismatch before SQL", () => {
    const routes = read("src/server/editorial/routes.ts");
    expect(routes).toContain('bodyFor: (scope) => (scope === "fictional_fixture" ? gateBody : reviewedGateBody),');
    expect(routes).toContain("body: def?.bodyFor ? def.bodyFor(expected) : def?.body,");
    const svc = read("src/server/editorial/service.ts");
    expect(svc).toContain(
      "sql`select public.teka_editorial_declare_gate(${rev}::uuid, ${b.manifestSha256}, ${b.gate}, ${b.outcome}, null, ${b.externalReference ?? null}, ${b.declaration}, ${b.attribution ?? null}, ${b.work}) as r`",
    );
    expect(svc).toContain('if (c.scope === "fictional_fixture") throw new EditorialRefusal(422, "validation_failed");');
    expect(svc).toContain('if (c.scope !== "fictional_fixture") throw new EditorialRefusal(422, "validation_failed");');
  });

  it("SQL: the definer builds the document AFTER the locks and the actor check, with the attribution ALREADY forced, then hashes it; a canonical caller digest is refused", () => {
    const dg = definition(code0022, "CREATE FUNCTION public.teka_editorial_declare_gate(");
    const f = flat(dg);
    expect(dg).toMatch(/p_attribution text DEFAULT NULL, p_work text DEFAULT NULL\) RETURNS jsonb/);
    expect(f.indexOf("FROM public.teka_editorial_actor(ARRAY['pedagogical_admin'], false);")).toBeLessThan(f.indexOf("doc := pg_catalog.jsonb_build_object("));
    expect(f.indexOf("attribution := 'synthetic_simulation';")).toBeLessThan(f.indexOf("doc := pg_catalog.jsonb_build_object("));
    expect(f).toContain("'attribution', attribution,");
    expect(f).toContain("'declarer', pg_catalog.jsonb_build_object('userId', a.a_user, 'role', a.a_role),");
    expect(f).toContain("'externalReferenceVerified', false,");
    expect(f).toContain("FROM public.teka_editorial_lineage_findings(p_rev) l");
    expect(f).toContain("ev_sha := public.teka_jsonb_sha256(doc); ev_ref := 'stored:teka-declared-review/1';");
    expect(f).toContain("IF p_evidence_sha IS NOT NULL OR p_work IS NULL THEN PERFORM public.teka_editorial_refuse('editorial_invalid_request');");
    // The fixture scope: the unchanged legacy citation (both required, no document).
    expect(f).toContain("IF p_evidence_sha IS NULL OR p_reference IS NULL OR p_work IS NOT NULL THEN PERFORM public.teka_editorial_refuse('editorial_invalid_request');");
    expect(dg).not.toMatch(/p_user|p_actor|p_declarer|p_name|p_scope|p_digest/);
  });

  it("SQL: the guard binds the stored document to ITS row (revision, manifest, scope, gate, outcome, declaration, forced attribution, actor, role) and its digest; fixture rows carry none", () => {
    const qa = flat(definition(code0022, "CREATE OR REPLACE FUNCTION public.teka_editorial_qa_gate_guard()"));
    for (const k of [
      "NEW.evidence_sha256 IS DISTINCT FROM public.teka_jsonb_sha256(NEW.evidence_document)",
      "NEW.evidence_reference IS DISTINCT FROM 'stored:teka-declared-review/1'",
      "NEW.evidence_document->>'packageRevisionId' IS DISTINCT FROM NEW.package_revision_id::text",
      "NEW.evidence_document->>'manifestSha256' IS DISTINCT FROM NEW.manifest_sha256",
      "NEW.evidence_document->>'executionScope' IS DISTINCT FROM scope",
      "NEW.evidence_document->>'declaration' IS DISTINCT FROM NEW.declaration",
      "NEW.evidence_document->>'attribution' IS DISTINCT FROM NEW.attribution",
      "NEW.evidence_document->'declarer'->>'userId' IS DISTINCT FROM NEW.actor_user_id::text",
      "NEW.evidence_document->'externalReferenceVerified' IS DISTINCT FROM 'false'::jsonb",
      "IF scope = 'fictional_fixture' AND NEW.evidence_document IS NOT NULL THEN",
    ]) {
      expect([k.slice(0, 60), qa.includes(k)]).toEqual([k.slice(0, 60), true]);
    }
    // The forcing happens before the document check (a copied « human » document is then refused).
    expect(qa.indexOf("NEW.attribution := 'synthetic_simulation';")).toBeLessThan(qa.indexOf("NEW.evidence_document->>'attribution' IS DISTINCT FROM NEW.attribution"));
    expect(code0022).toContain(
      `ALTER TABLE "editorial_qa_gate" ADD CONSTRAINT "editorial_qa_gate_evidence_document" CHECK ("editorial_qa_gate"."evidence_document" is null or ("editorial_qa_gate"."method" = 'declared' and jsonb_typeof("editorial_qa_gate"."evidence_document") = 'object'));`,
    );
  });

  it("the stored document is readable on the revision page (hash only as an audit detail); a non-document is never shown as one", () => {
    const doc = {
      schema: "teka-declared-review/1",
      revisionNo: 2,
      manifestSha256: sha64,
      executionScope: "canonical_rehearsal",
      declaration: `${REHEARSAL_PREFIX}D`,
      attribution: "synthetic_simulation",
      declarer: { userId: "0b3a6c1e-5f8a-4c3e-9d7a-2b1c3d4e5f60", role: "pedagogical_admin" },
      work: "Relecture des 44 guides.",
      externalReference: null,
      externalReferenceVerified: false,
      technicalGate: { outcome: "pass", reportSha256: sha64 },
      findings: [{ findingId: "f1", revisionNo: 1, severity: "minor", category: "language", level: "PS", date: "2026-09-03", body: "Coquille.", open: false, resolution: "resolved", resolutionNote: "Corrigée." }],
      declaredAt: "2026-09-03T08:00:00Z",
    };
    const r = reviewDocumentOf(doc)!;
    expect([r.work, r.attribution, r.declarerRole, r.externalReference, r.findings[0]!.body, r.findings[0]!.resolution, r.technicalGate?.outcome]).toEqual([
      "Relecture des 44 guides.",
      "synthetic_simulation",
      "pedagogical_admin",
      null,
      "Coquille.",
      "resolved",
      "pass",
    ]);
    for (const v of [null, {}, { schema: "teka-review-evidence/2" }, "x", []]) expect(reviewDocumentOf(v)).toBeNull();
    const page = read("src/app/pedagogie/revision/[revisionId]/page.tsx");
    expect(page).toContain("Compte rendu enregistré de ce contrôle");
    expect(page).toContain("(indiquée par la personne qui déclare ; non vérifiée)");
    expect(page).toContain("Empreinte calculée par le serveur (détail d’audit, rien à recopier)");
    const forms = read("src/components/editorial/ReviewForms.tsx");
    // The SHA-256 field exists ONLY in the fixture branch of the form.
    const fixtureBranch = forms.slice(forms.indexOf("{fixture ? (\n          <>"), forms.indexOf(") : (\n          <>"));
    expect(fixtureBranch).toContain('label="Empreinte SHA-256 de la preuve"');
    expect([...forms.matchAll(/Empreinte SHA-256 de la preuve"/g)]).toHaveLength(1);
    expect(forms).toContain('label="Travail de contrôle effectué"');
  });
});

/* ------------------------------------------------------------------------------- item 5 */
describe("item 5: the owner overview shows each guide's ACTUAL observation priorities, apart from the matrix observe tags", () => {
  const sept = p.lessonSlot.filter((s) => s.date.startsWith("2026-09"));
  const objectives = new Map(p.competency.map((c) => [c.id, c.objective_fr] as const));
  const tags: OverviewTag[] = p.lessonSlotTag
    .filter((t) => t.date.startsWith("2026-09"))
    .map((t) => ({ level: t.level, date: t.date, kind: t.kind, competencyId: t.competency_id, objectiveFr: objectives.get(t.competency_id) ?? null }));
  const lessons = [...sept].sort((a, b) => (a.level === b.level ? a.date.localeCompare(b.date) : a.level === "PS" ? -1 : 1)).map((s) => ({ level: s.level, date: s.date, content: lessonOf(s.level, s.date) }));
  const view = { lessons: [], findings: [] };
  const o = buildReviewOverview(lessons, tags, objectives, view);

  it("44 cards, 22 PS then 22 GS, by date", () => {
    expect([o.PS.length, o.GS.length]).toEqual([22, 22]);
    for (const lv of ["PS", "GS"] as const) expect(o[lv].map((l) => l.date)).toEqual([...o[lv].map((l) => l.date)].sort());
  });

  it("consolidation sessions PS 2026-09-21 and GS 2026-09-02: real priorities (revisited competencies with objectives, what to watch, where) although the matrix has NO observe tag", () => {
    for (const [lv, date] of [
      ["PS", "2026-09-21"],
      ["GS", "2026-09-02"],
    ] as const) {
      const g = o[lv].find((l) => l.date === date)!;
      const content = lessonOf(lv, date);
      expect([lv, date, g.consolidation, g.observe, g.focus]).toEqual([lv, date, true, [], []]);
      expect(g.priorities.map((x) => x.competencyId)).toEqual(content.observation.map((x) => x.competencyId));
      expect(g.priorities.length).toBeGreaterThanOrEqual(1);
      for (const pr of g.priorities) {
        expect(pr.slotTag).toBe("review");
        expect(pr.objectiveFr).toBe(objectives.get(pr.competencyId));
        expect([pr.watchFor.length > 0, pr.evidenceScope]).toEqual([true, "home"]);
      }
    }
  });

  it("every September guide has its stored priorities; a focus-only guide (no observe tag) still shows them, from its focus ids", () => {
    for (const lv of ["PS", "GS"] as const) for (const g of o[lv]) expect([lv, g.date, g.priorities.length >= 1]).toEqual([lv, g.date, true]);
    const focusOnly = [...o.PS, ...o.GS].find((g) => g.focus.length > 0 && g.observe.length === 0 && !g.consolidation);
    expect(focusOnly).toBeDefined();
    expect(focusOnly!.priorities.every((x) => x.slotTag === "focus")).toBe(true);
  });

  it("the component labels the two lists distinctly (no « Observations prévues » for matrix tags)", () => {
    const c = read("src/components/editorial/ReviewOverview.tsx");
    expect(c).toContain("Priorités d’observation du guide");
    expect(c).toContain('label="Repères d’observation de la matrice annuelle" items={l.observe}');
    expect(c).not.toContain("Observations prévues");
  });
});

/* ------------------------------------------------------------------------------- item 6 */
describe("item 6: operator failures never print an error's own text; address entry is masked", () => {
  const SENTINEL = "owner.sentinel.f7c2@exemple-prive.org";
  const SECRET = "Pw-sentinel-9Q4zK2mX";
  const URL_ = `postgres://teka_migrator:${SECRET}@db:5432/teka_dev`;
  const never = (s: string) => expect([s.includes(SENTINEL), s.includes(SECRET), s.includes("postgres://"), s.includes("select ")]).toEqual([false, false, false, false]);

  it("a DrizzleQueryError carrying the bound address (Root's characterisation) and its pg cause: only unexpected_error and the SQLSTATE", () => {
    const pgError = Object.assign(new Error(`duplicate key value; Key (email)=(${SENTINEL})`), { code: "23505", detail: `Key (email)=(${SENTINEL}) already exists.`, where: SENTINEL });
    const e = new DrizzleQueryError("select id from auth_user where email = $1 for update", [SENTINEL], pgError);
    expect(e.message).toContain(SENTINEL); // the hazard itself (pure Drizzle formatting)
    const line = safeFailureLine("provision-editorial", e, provisionRefusalCode, EDITORIAL_PROVISION_MESSAGES);
    never(line);
    expect(line).toBe(
      "[provision-editorial] failed (unexpected_error, sqlstate 23505): the error details are withheld because they can contain the account address, query parameters or connection data.",
    );
    expect(sqlStateOf(e)).toBe("23505");
  });

  it("connection / URL / password-like messages and stacks: withheld", () => {
    for (const e of [new Error(`connect ECONNREFUSED ${URL_}`), new TypeError(`bad ${SECRET}`), Object.assign(new Error("x"), { stack: `${URL_}\n at y` }), SENTINEL, { message: SENTINEL }, null, undefined]) {
      const line = safeFailureLine("seal-purpose", e, sealRefusalCode, SEAL_MESSAGES);
      never(line);
      expect(line).toContain("unexpected_error");
    }
  });

  it("known refusals print their allow-listed code and the STATIC table text, never the constructed message; unknown codes are unexpected", () => {
    const line = safeFailureLine("provision-editorial", new EditorialProvisionRefused("adult_not_found", `no account for ${SENTINEL}`), provisionRefusalCode, EDITORIAL_PROVISION_MESSAGES);
    expect(line).toBe(`[provision-editorial] refused (adult_not_found): ${EDITORIAL_PROVISION_MESSAGES.adult_not_found}`);
    never(safeFailureLine("provision-editorial", new EditorialProvisionRefused("weird_code", SENTINEL), provisionRefusalCode, EDITORIAL_PROVISION_MESSAGES));
    never(safeFailureLine("provision-editorial", new EditorialProvisionRefused(`a ${SENTINEL}`, SENTINEL), provisionRefusalCode, EDITORIAL_PROVISION_MESSAGES));
    expect(safeFailureLine("seal-purpose", new LocalGuardError(`bad ${URL_}`), sealRefusalCode, SEAL_MESSAGES)).toBe(`[seal-purpose] refused (local_guard): ${SEAL_MESSAGES.local_guard}`);
    expect(safeFailureLine("seal-purpose", new InputCancelled(), sealRefusalCode, SEAL_MESSAGES)).toContain("refused (cancelled)");
    const guard = Object.assign(new Error(SENTINEL), { code: "23514", constraint: "database_purpose_seal_binding", detail: SENTINEL });
    const g = safeFailureLine("seal-purpose", guard, sealRefusalCode, SEAL_MESSAGES);
    never(g);
    expect(g).toContain("refused (database_purpose_seal_binding)");
    never(safeFailureLine("seal-purpose", Object.assign(new Error(SENTINEL), { code: "23514", constraint: SENTINEL }), sealRefusalCode, SEAL_MESSAGES));
  });

  it("Node's argument-parser errors (which echo the offending argument) become invalid_arguments", () => {
    let caught: unknown = null;
    try {
      parseArgs({ args: [SENTINEL, `--x=${SECRET}`], options: { role: { type: "string" } }, strict: true, allowPositionals: false });
    } catch (e) {
      caught = e;
    }
    expect(caught).not.toBeNull();
    const line = safeFailureLine("provision-editorial", caught, provisionRefusalCode, EDITORIAL_PROVISION_MESSAGES);
    never(line);
    expect(line).toContain("refused (invalid_arguments)");
  });

  it("every refusal code the commands throw has a static message; the three CLIs print no error text of their own", () => {
    const codes = (src: string, cls: string) => [...src.matchAll(new RegExp(`new ${cls}\\("([a-z_]+)"`, "g"))].map((m) => m[1]!);
    const prov = read("scripts/operator/provision-editorial-lib.ts") + read("scripts/operator/provision-editorial.ts");
    for (const c of codes(prov, "EditorialProvisionRefused")) expect([c, Object.hasOwn(EDITORIAL_PROVISION_MESSAGES, c)]).toEqual([c, true]);
    const seal = read("scripts/operator/seal-purpose-lib.ts") + read("scripts/operator/seal-purpose.ts") + read("scripts/operator/prepare-rehearsal-db.ts");
    for (const c of codes(seal, "SealRefused")) expect([c, Object.hasOwn(SEAL_MESSAGES, c)]).toEqual([c, true]);
    for (const f of ["scripts/operator/provision-editorial.ts", "scripts/operator/seal-purpose.ts", "scripts/operator/prepare-rehearsal-db.ts"]) {
      const src = read(f);
      expect([f, /\.message|\.stack|\.detail|\.cause|console\.\w+\(e\b|String\(e\)|JSON\.stringify\(e\)/.test(src)]).toEqual([f, false]);
      expect([f, src.includes("main().catch((e: unknown) => {\n  console.error(safeFailureLine(")]).toEqual([f, true]);
    }
  });

  /** Drives askAll with an in-memory terminal: answers are typed when their prompt appears. */
  async function drive(questions: { text: string; hidden: boolean }[], typed: string[]): Promise<{ answers: string[] | Error; output: string }> {
    const input = new PassThrough();
    let output = "";
    let next = 0;
    let from = 0;
    const out = new Writable({
      write(chunk: Buffer, _enc, cb) {
        output += chunk.toString("utf8");
        // eslint-disable-next-line no-control-regex
        const plain = output.replace(/\u001b\[[0-9;]*[A-Za-z]/g, "");
        const at = next < questions.length && next < typed.length ? plain.indexOf(questions[next]!.text, from) : -1;
        if (at >= 0) {
          from = at + questions[next]!.text.length;
          const t = typed[next++]!;
          setImmediate(() => input.write(t));
        }
        cb();
      },
    });
    try {
      return { answers: await askAll(questions, { input, output: out }), output };
    } catch (e) {
      return { answers: e as Error, output };
    }
  }

  it("hidden answers (the address and its confirmation) are never echoed; prompts stay visible; a visible answer echoes", async () => {
    const r = await drive(
      [
        { text: "Adresse : ", hidden: true },
        { text: "Retapez : ", hidden: true },
        { text: "> ", hidden: false },
      ],
      [`${SENTINEL}\r`, `${SENTINEL}\r`, "Déclaration visible\r"],
    );
    expect(r.answers).toEqual([SENTINEL, SENTINEL, "Déclaration visible"]);
    expect(r.output).toContain("Adresse : ");
    expect(r.output).toContain("Retapez : ");
    expect(r.output).not.toContain(SENTINEL);
    expect(r.output).toContain("Déclaration visible");
  });

  it("Ctrl+C cancels with InputCancelled (nothing returned, nothing echoed)", async () => {
    const r = await drive([{ text: "Adresse : ", hidden: true }], [`${SENTINEL.slice(0, 5)}\u0003`]);
    expect(r.answers).toBeInstanceOf(InputCancelled);
    expect(r.output).not.toContain(SENTINEL.slice(0, 5));
  });
});

/* ------------------------------------------------------------------------------- item 7 */
describe("item 7: a truthful seal dry run, no false success on a closed seal, synthetic rehearsal participation", () => {
  it("the dry run checks EXACTLY the seal guard's emptiness list, plus the sealed curriculum and the staff_guard singleton", () => {
    const seal = definition(code0022, "CREATE FUNCTION public.teka_database_purpose_seal_guard()");
    const freshness = seal.slice(seal.indexOf("IF EXISTS (SELECT 1 FROM public.auth_user)"));
    expect([...freshness.matchAll(/EXISTS \(SELECT 1 FROM public\.(\w+)\)/g)].map((m) => m[1])).toEqual([...SEAL_EMPTY_TABLES]);
    expect(seal).toContain("SELECT r.id INTO crev FROM public.curriculum_revision r WHERE r.sealed ORDER BY r.imported_at DESC LIMIT 1;");
    expect(seal).toContain("(SELECT count(g.id) FROM public.staff_guard g) <> 1");
    const ok: Record<string, unknown> = Object.fromEntries([["sealed_curriculum", true], ["staff_guard_singleton", true], ...SEAL_EMPTY_TABLES.map((t): [string, boolean] => [t, false])]);
    expect(sealBlockers(ok)).toEqual([]);
    expect(sealBlockers({ ...ok, sealed_curriculum: false, learning_test_clock: true, editorial_media: true })).toEqual(["sealed_curriculum", "editorial_media", "learning_test_clock"]);
    expect(sealBlockers({ ...ok, staff_guard_singleton: null })).toEqual(["staff_guard_singleton"]);
    expect(sealBlockers({})).toEqual(["sealed_curriculum", "staff_guard_singleton", ...SEAL_EMPTY_TABLES]);
  });

  it("an existing seal succeeds idempotently ONLY when the class SQL computes now is the requested purpose; a present-but-closed seal is refused, never repaired", () => {
    const lib = read("scripts/operator/seal-purpose-lib.ts");
    const block = lib.slice(lib.indexOf("if (row) {"), lib.indexOf("if (!input.execute) {"));
    expect(block).toContain('if (row.purpose !== purpose) throw new SealRefused("already_sealed_other"');
    expect(block).toContain('if (cls !== purpose) throw new SealRefused("sealed_but_closed"');
    expect(block.indexOf('"sealed_but_closed"')).toBeLessThan(block.indexOf('status: "already_sealed"'));
    expect(block).not.toMatch(/insert|update|delete/i);
    expect(lib).toMatch(/eligibleNow: blockers\.length === 0, blockers/);
    expect(read("scripts/operator/seal-purpose.ts")).toContain("nothing is reserved");
  });

  it("only a genuine canonical_local grant records the operator's participation attestation; a rehearsal grant is a synthetic simulation", () => {
    const lib = read("scripts/operator/provision-editorial-lib.ts");
    expect(lib).toContain('participation: purpose === "canonical_local" ? "attested_by_operator" : "synthetic_simulation",');
    expect(lib).not.toContain('participation: "attested_by_operator"');
  });

  it("the legacy provisioner's stale « staff MFA does not exist » comment is corrected; its scope and adult-first order are unchanged", () => {
    const lib = read("scripts/operator/provision-lib.ts");
    expect(lib).not.toContain("Staff MFA does not exist yet");
    expect(lib).toContain("'pending_mfa_enrollment'");
    expect(lib).toContain('if (input.role !== "superadmin") throw new ProvisionRefused("role_not_provisionable"');
    expect(lib.indexOf(".from(schema.authUser)")).toBeLessThan(lib.indexOf("from(schema.staffGuard)"));
  });
});

/* ------------------------------------------------------------------------------- item 9 */
describe("item 9: documentation and configuration facts", () => {
  it("the owner procedure names the local Mailpit inbox (not an external mailbox) and keeps secrets owner-only", () => {
    const doc = read("docs/phase3e/OWNER_ACCESS_PROCEDURE.md");
    expect(doc).toContain("http://127.0.0.1:8029");
    expect(doc).not.toMatch(/in \*\*your own mailbox\*\*|dans votre propre messagerie/);
    expect(doc).toMatch(/NOT proof .*external mailbox/i);
  });

  it("operator commands are zsh-safe: no unquoted command string in a variable expanded as $E", () => {
    const doc = read("docs/phase3e/OPERATOR_COMMANDS.md");
    expect(doc).not.toMatch(/^E=|\$E\b/m);
    expect(doc).toContain("docker compose -p teka-edu-phase3e --env-file .env.phase3e -f compose.yaml -f compose.phase3e.yaml");
  });

  it("canonical and rehearsal apps share the teka3e cookie names and are separated by HOST NAME (localhost:3006 versus 127.0.0.1:3007), consistently in compose, cookies and docs", () => {
    const compose = read("compose.phase3e.yaml");
    const canonical = /APP_ORIGIN: (http:\/\/[^\s]+)/.exec(compose.slice(compose.indexOf("\n  app:\n"), compose.indexOf("\n  tools:\n")))![1]!;
    const rehearsal = /APP_ORIGIN: (http:\/\/[^\s]+)/.exec(compose.slice(compose.indexOf("\n  rehearsal-app:\n")))![1]!;
    expect([canonical, rehearsal]).toEqual(["http://localhost:3006", "http://127.0.0.1:3007"]);
    expect(new URL(canonical).hostname).not.toBe(new URL(rehearsal).hostname);
    expect(read("src/server/config/cookies.ts")).toContain("the two HOST NAMES differ");
    const ops = read("docs/phase3e/OPERATOR_COMMANDS.md");
    expect([ops.includes("http://localhost:3006"), ops.includes("http://127.0.0.1:3007")]).toEqual([true, true]);
  });

  it("the readiness document separates what this authoring gate did not execute from what is out of phase", () => {
    const doc = read("docs/phase3e/CANONICAL_EDITORIAL_READINESS.md");
    expect(doc).toContain("NOT EXECUTED IN THIS AUTHORING GATE");
    expect(doc).toContain("OUT OF PHASE 3E");
    expect(doc).not.toMatch(/native05-delivery\.md/);
  });

  it("the shell strip follows the SQL-validated scope; the fixture text is unchanged", () => {
    const shell = read("src/components/editorial/EditorialShell.tsx");
    expect(shell).toContain(
      'fictional_fixture: "Environnement local de test · contenus FICTIFS uniquement · aucune leçon réelle, aucune acceptation réelle par la personne responsable du contenu",',
    );
    expect(shell).toContain('{STRIP[scope ?? "fictional_fixture"]}');
  });
});

/* -------------------------------------------------------------- the amended snapshot */
describe("snapshot 0022 = the drizzle schema (amended in place; never applied)", () => {
  it("evidence_document (jsonb, nullable) and its CHECK are in the snapshot exactly as in the SQL and schema", () => {
    type Snap = { tables: Record<string, { columns: Record<string, unknown>; checkConstraints: Record<string, { name: string; value: string }> }> };
    const s22 = JSON.parse(read(`${M}meta/0022_snapshot.json`)) as Snap;
    const q = s22.tables["public.editorial_qa_gate"]!;
    expect(q.columns.evidence_document).toEqual({ name: "evidence_document", type: "jsonb", primaryKey: false, notNull: false });
    const c = q.checkConstraints.editorial_qa_gate_evidence_document!;
    expect(code0022).toContain(`ADD CONSTRAINT "editorial_qa_gate_evidence_document" CHECK (${c.value});`);
    expect(read("src/server/db/schema/editorial.ts")).toContain('evidenceDocument: jsonb("evidence_document"),');
    expect(createHash("sha256").update(read(`${M}meta/0021_snapshot.json`)).digest("hex")).toBe("61bc6b3461c7068e4a107c63d5eb326f2111d385f95941981e701699ab8b45d6");
  });
});

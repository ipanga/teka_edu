/**
 * OVH production readiness S3 (migration 0023): pure rules and static pins. The SQL behaviour is real-PG
 * (tests/integration/production-purpose.test.ts, lab cluster only).
 */
import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { assertMigrationHead, failureLine, parseCommand, planMigrationTarget, PRODUCTION_ROLE_MESSAGES } from "../../scripts/db/production/run-lib";
import { PRODUCTION_ROLES, validateProductionRoleInput } from "../../scripts/db/production/purpose-lib";
import { ProductionDbError, readMigratorSettings } from "../../scripts/db/production/production-db";
import { PARTICIPATION_STATEMENT } from "../../scripts/operator/provision-editorial-lib";
import { PRODUCTION_DATABASE, PRODUCTION_EDITORIAL, productionEditorialIssues, refusedEnvironmentIssues } from "@/server/config/production";
import { CANONICAL_PRODUCTION_CONFIRMATION, CANONICAL_PRODUCTION_DATABASE, expectedPurposeClass, parseEditorialMode } from "@/server/editorial/config";
import { EXPECTED_SCHEMA_RELEASE, PRODUCTION_PROBE, productionReady, V2_MIGRATIONS_WITHOUT_OBJECT, V2_REQUIRED_OBJECTS, type ReadinessFacts } from "@/server/health";
import { EXECUTION_SCOPES, isGenuineScope, manifestScope, scopeTextIssue } from "@/shared/contracts/provenance";
import { SCOPE_LABEL } from "@/shared/i18n/editorial-fr";

const ROOT = path.resolve(import.meta.dirname, "../..");
const M = "src/server/db/migrations/";
const read = (p: string) => readFileSync(path.join(ROOT, p), "utf8");
const sha = (p: string) => createHash("sha256").update(readFileSync(path.join(ROOT, p))).digest("hex");

describe("migration 0023: the exact reviewed file, its journal entry and snapshot", () => {
  it("is byte-identical to the Codex-reviewed draft (SHA-256 d4d6c3db…); any edit needs a new exact review", () => {
    expect(sha(`${M}0023_production_purpose.sql`)).toBe("d4d6c3db04fb083ddaeccbd46e511710d3321377fa6dfdd8c43835b7bde008ea");
  });

  it("the journal appends exactly 0023 after 0022 (historical S3 pin; frozen since the 2026-11-21 release); its snapshot is 0022's schema with a new id chained to it", () => {
    const all = (JSON.parse(read(`${M}meta/_journal.json`)) as { entries: { idx: number; version: string; when: number; tag: string; breakpoints: boolean }[] }).entries;
    // V2 Phase 05-B appends 0026, V2 Phase 06 0027, V2 Phase 07-B.1 0028, V2 Phase 07-C 0029 and 0030, V2 Phase 07-D.1 0031,
    // V2 Phase 09-A 0032, V2 Phase 10-A 0033; the historical prefix ends at 0025.
    expect(all).toHaveLength(34);
    const j = all.slice(0, 26);
    expect(j[25]!.tag).toBe("0025_v2_pilot");
    // V2 Phase 02 appends exactly ONE additive entry (0024, pinned in the block below), V2 Phase 03 exactly ONE more
    // (0025_v2_pilot, separate schema teka_v2_pilot; pinned there too); 0000-0023 stay exact.
    // 0021-0023 are now released history: their exact authoring times are pinned (0000-0020 in lesson-rules.test.ts).
    expect(j[21]).toEqual({ idx: 21, version: "7", when: 1793310066000, tag: "0021_editorial_lesson_rules_effective", breakpoints: true });
    expect(j[22]).toEqual({ idx: 22, version: "7", when: 1793315520000, tag: "0022_editorial_canonical_readiness", breakpoints: true });
    expect(j[23]).toEqual({ idx: 23, version: "7", when: 1795040260942, tag: "0023_production_purpose", breakpoints: true });
    expect(j[23]!.when).toBeGreaterThan(j[22]!.when);
    const s22 = JSON.parse(read(`${M}meta/0022_snapshot.json`)) as Record<string, unknown>;
    const s23 = JSON.parse(read(`${M}meta/0023_snapshot.json`)) as Record<string, unknown>;
    expect({ ...s23, id: null, prevId: null }).toEqual({ ...s22, id: null, prevId: null });
    expect([s23.prevId === s22.id, s23.id !== s22.id]).toEqual([true, true]);
  });

  it("the readiness schema level is the LEGACY marker: the 0023 journal tag AND the 0023 SQL constant (no longer the last journal tag since V2 0024)", () => {
    const j = (JSON.parse(read(`${M}meta/_journal.json`)) as { entries: { tag: string }[] }).entries;
    expect(EXPECTED_SCHEMA_RELEASE).toBe("0023_production_purpose");
    expect(EXPECTED_SCHEMA_RELEASE).toBe(j[23]!.tag);
    expect(read(`${M}0023_production_purpose.sql`)).toContain(`SELECT '${EXPECTED_SCHEMA_RELEASE}'::text`);
  });
});

/**
 * V2 Phase 02: the additive forward 0024 introduces the SEPARATE V2 schema only. Its exact tag and bytes belong to the
 * storage task (and Codex's exact SQL review); this block discovers the tag from the branch's journal and pins the
 * shape every reviewed forward has had, plus the readiness invariant: 0024 never redefines the legacy markers, so a
 * production database at 0024 still reports public.teka_schema_release() = '0023_production_purpose'.
 */
describe("migration 0024 (V2 Phase 02): one additive journal entry; the legacy readiness marker stays 0023", () => {
  type Entry = { idx: number; version: string; when: number; tag: string; breakpoints: boolean };
  const journal = () => JSON.parse(read(`${M}meta/_journal.json`)) as { version: string; dialect: string; entries: Entry[] };
  const V2_TAG = /^0024_[a-z0-9_]*v2[a-z0-9_]*$/;
  /** The Phase 02 accepted tag and authoring time (no longer the journal tail since V2 Phase 03 0025). */
  const V2_EXACT = { idx: 24, version: "7", when: 1796336400000, tag: "0024_v2_foundations", breakpoints: true };
  /** V2 Phase 03: the one additive pilot entry after 0024 (separate schema teka_v2_pilot). */
  const PILOT_TAG = "0025_v2_pilot";
  const tail = () => journal().entries[24];
  const pilot = () => journal().entries[25];
  /** A migration's SQL without line comments (prose may name the markers; code may not redefine them). */
  const codeOf = (tag: string) =>
    read(`${M}${tag}.sql`)
      .split("\n")
      .filter((l) => !l.trimStart().startsWith("--"))
      .join("\n");
  const code0024 = () => codeOf(tail()!.tag);

  it("the journal shape is unchanged: exactly ONE entry idx 24 (the accepted 0024_v2_foundations, later than 0023), then exactly ONE idx 25 0025_v2_pilot (V2 Phase 03), nothing after", () => {
    const j = journal();
    expect(Object.keys(j).sort()).toEqual(["dialect", "entries", "version"]);
    expect([j.version, j.dialect]).toEqual(["7", "postgresql"]);
    expect(j.entries).toHaveLength(34);
    expect(j.entries[26]!.tag).toBe("0026_v2_release");
    expect(j.entries[26]!.when).toBeGreaterThan(j.entries[25]!.when);
    expect(j.entries[27]!.tag).toBe("0027_v2_calendar_learning_days");
    expect(j.entries[27]!.when).toBeGreaterThan(j.entries[26]!.when);
    expect(j.entries[28]!.tag).toBe("0028_v2_resume_and_history");
    expect(j.entries[28]!.when).toBeGreaterThan(j.entries[27]!.when);
    expect(j.entries[29]!.tag).toBe("0029_v2_security_admin");
    expect(j.entries[30]!.tag).toBe("0030_v2_superadmin_console");
    expect(j.entries[31]!.tag).toBe("0031_v2_not_assessed");
    expect(j.entries[31]!.when).toBeGreaterThan(j.entries[30]!.when);
    expect(j.entries[32]!.tag).toBe("0032_v2_pilot_programme");
    expect(j.entries[32]!.when).toBeGreaterThan(j.entries[31]!.when);
    expect(j.entries[33]!.tag).toBe("0033_v2_programme_school_year");
    expect(j.entries[33]!.when).toBeGreaterThan(j.entries[32]!.when);
    expect(j.entries[29]!.when).toBeGreaterThan(j.entries[28]!.when);
    j.entries.forEach((e, i) => expect([i, Object.keys(e).sort(), e.idx, e.version, e.breakpoints]).toEqual([i, ["breakpoints", "idx", "tag", "version", "when"], i, "7", true]));
    const e = tail()!;
    expect([e.tag, V2_TAG.test(e.tag)]).toEqual([e.tag, true]);
    expect(e).toEqual(V2_EXACT);
    expect(Number.isSafeInteger(e.when)).toBe(true);
    expect(e.when).toBeGreaterThan(j.entries[23]!.when);
    expect(j.entries.filter((x) => x.tag.startsWith("0024_"))).toHaveLength(1);
    const p = pilot()!;
    expect(p).toEqual({ idx: 25, version: "7", when: p.when, tag: PILOT_TAG, breakpoints: true });
    expect(Number.isSafeInteger(p.when)).toBe(true);
    expect(p.when).toBeGreaterThan(e.when);
    expect(j.entries.filter((x) => x.tag.startsWith("0025_"))).toHaveLength(1);
  });

  it("the migration folder holds exactly the 34 journal SQL files and the 34 snapshots 0000-0033 (0024 chained to 0023, 0025 to 0024, 0026 to 0025, 0027 to 0026, 0028 to 0027, 0029 to 0028, 0030 to 0029, 0031 to 0030, 0032 to 0031, 0033 to 0032, all ids unique)", () => {
    const tags = journal().entries.map((e) => e.tag);
    const files = readdirSync(path.join(ROOT, M)).filter((f) => f.endsWith(".sql")).sort();
    expect(files).toEqual(tags.map((t) => `${t}.sql`).sort());
    const snaps = readdirSync(path.join(ROOT, M, "meta")).filter((f) => f.endsWith("_snapshot.json")).sort();
    // 0026_snapshot.json is required like every other entry's; this fails until it is added.
    expect(snaps).toHaveLength(34);
    expect(snaps).toEqual(tags.map((t) => `${t.slice(0, 4)}_snapshot.json`).sort());
    type Snap = { id: string; prevId: string; version: string; dialect: string; tables: Record<string, unknown> };
    const all = snaps.map((f) => JSON.parse(read(`${M}meta/${f}`)) as Snap);
    const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
    for (const s of all) expect([s.id, UUID.test(s.id), UUID.test(s.prevId), s.version, s.dialect]).toEqual([s.id, true, true, "7", "postgresql"]);
    expect(new Set(all.map((s) => s.id)).size).toBe(34);
    const [s23, s24, s25, s26, s27, s28, s29, s30, s31, s32, s33] = all.slice(23) as [Snap, Snap, Snap, Snap, Snap, Snap, Snap, Snap, Snap, Snap, Snap];
    // 0033 (TEKA-V2-P10A) changes ONE check constraint of teka_v2_release.pilot_programme (window 62 -> 366 days), chained.
    expect(s33.prevId).toBe(s32.id);
    expect(Object.keys(s33.tables)).toEqual(Object.keys(s32.tables));
    for (const [name, table] of Object.entries(s32.tables)) if (name !== "teka_v2_release.pilot_programme") expect([name, s33.tables[name]]).toEqual([name, table]);
    type Checked = { checkConstraints: Record<string, { name: string; value: string }> } & Record<string, unknown>;
    const p32 = s32.tables["teka_v2_release.pilot_programme"] as Checked;
    const p33 = s33.tables["teka_v2_release.pilot_programme"] as Checked;
    expect({ ...p33, checkConstraints: null }).toEqual({ ...p32, checkConstraints: null });
    expect(Object.keys(p33.checkConstraints)).toEqual(Object.keys(p32.checkConstraints));
    expect(p33.checkConstraints.pilot_programme_window_check!.value).toBe(p32.checkConstraints.pilot_programme_window_check!.value.replace(/<= 62$/, "<= 366"));
    expect(p33.checkConstraints.pilot_programme_window_check!.value).toMatch(/<= 366$/);
    // 0032 (TEKA-V2-P09A) adds exactly one table, teka_v2_release.pilot_programme (drizzle-kit generated), chained.
    expect(s32.prevId).toBe(s31.id);
    expect(Object.keys(s32.tables).sort()).toEqual([...Object.keys(s31.tables), "teka_v2_release.pilot_programme"].sort());
    for (const [name, table] of Object.entries(s31.tables)) expect([name, s32.tables[name]]).toEqual([name, table]);
    // 0031 (TEKA-V2-P07D.1, TD-32) adds exactly one table, teka_v2_pilot.attempt_not_assessed (drizzle-kit generated), chained.
    expect(s31.prevId).toBe(s30.id);
    expect(Object.keys(s31.tables).sort()).toEqual([...Object.keys(s30.tables), "teka_v2_pilot.attempt_not_assessed"].sort());
    for (const [name, table] of Object.entries(s30.tables)) expect([name, s31.tables[name]]).toEqual([name, table]);
    // 0030 (local Superadmin console) adds a schema-local table and functions outside the Drizzle schema: same tables, chained.
    expect(s30.prevId).toBe(s29.id);
    expect(s30.tables).toEqual(s29.tables);
    // 0029 (security functions, a trigger, one function grant) records no table change: same schema as 0028, chained.
    expect(s29.prevId).toBe(s28.id);
    expect(s29.tables).toEqual(s28.tables);
    // 0028 (resumable flag + fixture history policy) adds a function and a policy only, which snapshots do not record:
    // the same schema as 0027 with a new id chained to it.
    expect(s28.prevId).toBe(s27.id);
    expect(s28.tables).toEqual(s27.tables);
    // 0027 (calendar learning days) is chained to 0026: same tables, and the only metadata change is the dropped
    // lesson_edition_pilot_window CHECK (replaced by a trigger, which snapshots do not record).
    expect(s27.prevId).toBe(s26.id);
    expect(Object.keys(s27.tables).sort()).toEqual(Object.keys(s26.tables).sort());
    for (const [name, table] of Object.entries(s26.tables)) {
      if (name !== "teka_v2_pilot.lesson_edition") expect([name, s27.tables[name]]).toEqual([name, table]);
    }
    const le26 = s26.tables["teka_v2_pilot.lesson_edition"] as { checkConstraints: Record<string, unknown> };
    const le27 = s27.tables["teka_v2_pilot.lesson_edition"] as { checkConstraints: Record<string, unknown> };
    const { lesson_edition_pilot_window: dropped, ...kept } = le26.checkConstraints;
    expect(dropped).toBeDefined();
    expect(le27).toEqual({ ...le26, checkConstraints: kept });
    // 0026 is chained to 0025, keeps every table and adds exactly the three release tables.
    expect(s26.prevId).toBe(s25.id);
    expect(Object.keys(s26.tables).filter((name) => !(name in s25.tables)).sort()).toEqual([
      "teka_v2_release.edition_approval",
      "teka_v2_release.pilot_household",
      "teka_v2_release.runtime_toggle",
    ]);
    expect(Object.keys(s25.tables).filter((name) => !(name in s26.tables))).toEqual([]);
    // The known exact chain 0023 -> 0024 -> 0025 (0025 independently generated by drizzle-kit and chained to 0024).
    expect([s23.id, s24.prevId, s24.id, s25.prevId, s25.id]).toEqual([
      "378d5921-432a-40ef-aa30-f1b07d8fbf29",
      "378d5921-432a-40ef-aa30-f1b07d8fbf29",
      "a4baa607-787c-44fc-8993-adb46248a8b0",
      "a4baa607-787c-44fc-8993-adb46248a8b0",
      "d4dce0bd-a969-4f99-abd0-6977e47a555f",
    ]);
    // 0025 is additive: every table 0024 knew is preserved with identical metadata.
    for (const [name, table] of Object.entries(s24.tables)) expect([name, s25.tables[name]]).toEqual([name, table]);
    expect(Object.keys(s25.tables).length).toBeGreaterThan(Object.keys(s24.tables).length);
  });

  it("0024 (and the V2 Phase 03 0025) never creates, replaces, alters, drops, grants or revokes the legacy readiness markers", () => {
    for (const code of [code0024(), codeOf(PILOT_TAG)]) {
      expect(code.trim().length).toBeGreaterThan(0);
      for (const fn of ["teka_schema_release", "teka_database_purpose_class"]) {
        expect([fn, new RegExp(`\\b(CREATE|ALTER|DROP)\\s+(OR\\s+REPLACE\\s+)?FUNCTION\\s+("?public"?\\.)?"?${fn}\\b`, "i").test(code)]).toEqual([fn, false]);
        expect([fn, new RegExp(`\\b(GRANT|REVOKE)\\b[^;]*\\bON\\s+FUNCTION\\s+("?public"?\\.)?"?${fn}\\b`, "i").test(code)]).toEqual([fn, false]);
      }
    }
    // No other file states a schema-release constant: the only definition is 0023's.
    const definers = journal().entries.filter((e) => /\bFUNCTION\s+("?public"?\.)?"?teka_schema_release\b/i.test(codeOf(e.tag)));
    expect(definers.map((e) => e.tag)).toEqual(["0023_production_purpose"]);
  });

  it("readiness: ready only at the legacy marker; the V2 tail tag (or any later tag) as schema level is NOT ready", () => {
    expect(EXPECTED_SCHEMA_RELEASE).not.toBe(tail()!.tag);
    expect(EXPECTED_SCHEMA_RELEASE).not.toBe(pilot()!.tag);
    expect(EXPECTED_SCHEMA_RELEASE).toBe(journal().entries[23]!.tag);
    const good: ReadinessFacts = { database: "teka_production", currentUser: "teka_app", sessionUser: "teka_app", privileged: false, purposeClass: "canonical_production", schemaRelease: "0023_production_purpose", v2Objects: V2_REQUIRED_OBJECTS.length };
    expect(productionReady(good)).toBe(true);
    for (const s of [tail()!.tag, pilot()!.tag, "0024_future", "0022_editorial_canonical_readiness", "0023_production_purpose ", ""]) expect([s, productionReady({ ...good, schemaRelease: s })]).toEqual([s, false]);
  });
});

describe("the production editorial mode (default disabled; exact pair only; production only)", () => {
  const prod = { TEKA_ENV: "production" };
  const pair = { TEKA_EDITORIAL_FEATURE: "canonical_production", TEKA_EDITORIAL_CANONICAL_CONFIRM: "production-canonical-teka_production" };
  const err = (env: Record<string, string | undefined>) => {
    try {
      parseEditorialMode(env);
      return "ok";
    } catch (e) {
      return (e as Error).name;
    }
  };

  it("the pinned names agree", () => {
    expect(CANONICAL_PRODUCTION_DATABASE).toBe(PRODUCTION_DATABASE.database);
    expect(CANONICAL_PRODUCTION_CONFIRMATION).toBe(PRODUCTION_EDITORIAL.confirmation);
    expect(PRODUCTION_EDITORIAL.feature).toBe("canonical_production");
  });

  it("disabled by default in production; enabled only by the exact pair; serves the canonical_production class only", () => {
    expect(parseEditorialMode(prod)).toBe("disabled");
    expect(parseEditorialMode({ ...prod, ...pair })).toBe("canonical_production");
    expect(expectedPurposeClass("canonical_production")).toBe("canonical_production");
  });

  it("refuses every other production setting", () => {
    expect(err({ ...prod, TEKA_EDITORIAL_FEATURE: "canonical_production" })).toBe("EditorialConfigError");
    expect(err({ ...prod, ...pair, TEKA_EDITORIAL_CANONICAL_CONFIRM: "production-canonical-teka_dev" })).toBe("EditorialConfigError");
    expect(err({ ...prod, ...pair, TEKA_EDITORIAL_CANONICAL_CONFIRM: "local-canonical-teka_dev" })).toBe("EditorialConfigError");
    expect(err({ ...prod, ...pair, DATABASE_URL: "postgres://teka_app:x@10.20.0.2:5432/teka_production" })).toBe("EditorialConfigError");
    for (const m of ["fixture", "canonical_rehearsal", "canonical_local", "on", "canonical-production"]) {
      expect([m, err({ ...prod, TEKA_EDITORIAL_FEATURE: m })]).toEqual([m, "EditorialConfigError"]);
    }
    expect(err({ ...prod, TEKA_EDITORIAL_CANONICAL_CONFIRM: pair.TEKA_EDITORIAL_CANONICAL_CONFIRM })).toBe("EditorialConfigError");
  });

  it("canonical_production is refused outside production; the local modes are unchanged", () => {
    for (const e of ["local", "test", "ci", undefined]) expect([e, err({ TEKA_ENV: e, ...pair })]).toEqual([e, "EditorialConfigError"]);
    expect(parseEditorialMode({ TEKA_ENV: "local", DATABASE_URL: "postgres://u:p@127.0.0.1:5432/teka_dev", TEKA_EDITORIAL_FEATURE: "canonical_local", TEKA_EDITORIAL_CANONICAL_CONFIRM: "local-canonical-teka_dev" })).toBe(
      "canonical_local",
    );
    expect(parseEditorialMode({ TEKA_ENV: "test", DATABASE_URL: "postgres://u:p@127.0.0.1:5432/teka_test_abcdef", TEKA_EDITORIAL_FEATURE: "canonical_rehearsal" })).toBe("canonical_rehearsal");
    expect(parseEditorialMode({ TEKA_ENV: "local" })).toBe("disabled");
  });

  it("the production validator: both absent or the exact pair; the migrator path still refuses both variables", () => {
    expect(productionEditorialIssues({})).toEqual([]);
    expect(productionEditorialIssues(pair)).toEqual([]);
    expect(productionEditorialIssues({ TEKA_EDITORIAL_FEATURE: "off" })).toHaveLength(1);
    expect(productionEditorialIssues({ TEKA_EDITORIAL_FEATURE: "" })).toHaveLength(1);
    expect(productionEditorialIssues({ TEKA_EDITORIAL_CANONICAL_CONFIRM: pair.TEKA_EDITORIAL_CANONICAL_CONFIRM })).toHaveLength(1);
    expect(productionEditorialIssues({ ...pair, TEKA_EDITORIAL_FEATURE: "canonical_local" })).toHaveLength(1);
    expect(JSON.stringify(productionEditorialIssues({ TEKA_EDITORIAL_FEATURE: "secret-looking-value" }))).not.toContain("secret-looking-value");
    expect(refusedEnvironmentIssues(pair)).toEqual(["TEKA_EDITORIAL_FEATURE must not be set in production", "TEKA_EDITORIAL_CANONICAL_CONFIRM must not be set in production"]);
    expect(refusedEnvironmentIssues(pair, { allowProductionEditorial: true })).toEqual([]);
    expect(() => readMigratorSettings({ TEKA_ENV: "production", TEKA_CONFIRM_DATABASE: "teka_production", ...pair }, () => undefined)).toThrow(ProductionDbError);
  });
});

describe("provenance: canonical_production is genuine content with the canonical_local text rules", () => {
  it("scope list, manifest scope, genuine helper and text rules", () => {
    expect(EXECUTION_SCOPES).toContain("canonical_production");
    expect(manifestScope({ contentOrigin: "canonical", executionScope: "canonical_production" })).toBe("canonical_production");
    expect(manifestScope({ contentOrigin: "fictional_fixture", executionScope: "canonical_production" })).toBeNull();
    expect(manifestScope({ contentOrigin: "canonical", executionScope: "production" })).toBeNull();
    expect([isGenuineScope("canonical_production"), isGenuineScope("canonical_local"), isGenuineScope("canonical_rehearsal"), isGenuineScope("fictional_fixture")]).toEqual([true, true, false, false]);
    expect(scopeTextIssue("canonical_production", "[ESSAI SYNTHÉTIQUE] x", true)).toBe("reserved_marker");
    expect(scopeTextIssue("canonical_production", "[FICTIF] x", false)).toBe("reserved_marker");
    expect(scopeTextIssue("canonical_production", "Un personnage fictif.", true)).toBeNull();
    expect(SCOPE_LABEL.canonical_production).toBe("Contenu réel de production");
  });
});

describe("readiness: production facts and bounded probing", () => {
  const good: ReadinessFacts = { database: "teka_production", currentUser: "teka_app", sessionUser: "teka_app", privileged: false, purposeClass: "canonical_production", schemaRelease: EXPECTED_SCHEMA_RELEASE, v2Objects: V2_REQUIRED_OBJECTS.length };

  it("ready only for the pinned database, runtime role, unprivileged, sealed production class and exact schema level", () => {
    expect(productionReady(good)).toBe(true);
    const bad: Partial<ReadinessFacts>[] = [
      { database: "teka_test_restore" },
      { currentUser: "teka_migrator" },
      { sessionUser: "teka_admin" },
      { privileged: true },
      { privileged: null },
      { purposeClass: "closed" },
      { purposeClass: "canonical_local" },
      { purposeClass: null },
      { schemaRelease: null },
      { schemaRelease: "0024_future" },
      // Phase 08 R05: a database without every V2 migration object (0024-0032) is not ready for this build.
      { v2Objects: null },
      { v2Objects: 0 },
      { v2Objects: V2_REQUIRED_OBJECTS.length - 1 },
      { v2Objects: V2_REQUIRED_OBJECTS.length + 1 },
    ];
    for (const b of bad) expect([b, productionReady({ ...good, ...b })]).toEqual([b, false]);
  });

  it("R05: one characteristic catalog object per journal migration after 0023, each created by that migration's own SQL", () => {
    const entries = (JSON.parse(read(`${M}meta/_journal.json`)) as { entries: { tag: string }[] }).entries;
    // Adding a migration fails here until it is given its own object (or the decision is recorded:
    // V2_MIGRATIONS_WITHOUT_OBJECT, Phase 10-A 0033, which only replaces a CHECK rule).
    expect([...V2_REQUIRED_OBJECTS.map((o) => o.migration), ...V2_MIGRATIONS_WITHOUT_OBJECT]).toEqual(entries.slice(24).map((e) => e.tag));
    for (const m of V2_MIGRATIONS_WITHOUT_OBJECT) expect([m, /\bCREATE\s+(TABLE|FUNCTION|SCHEMA|VIEW|INDEX)\b/i.test(read(`${M}${m}.sql`))]).toEqual([m, false]);
    for (const o of V2_REQUIRED_OBJECTS) {
      const code = read(`${M}${o.migration}.sql`);
      // 0032 creates its table with IF NOT EXISTS (idempotent, shape-checked right after).
      const rx = new RegExp(`\\bCREATE\\s+${o.kind === "table" ? "TABLE(?:\\s+IF\\s+NOT\\s+EXISTS)?" : "FUNCTION"}\\s+"?${o.schema}"?\\."?${o.name}"?\\s*\\(`, "i");
      expect([o.migration, rx.test(code)]).toEqual([o.migration, true]);
      // No earlier migration creates it: presence really means "this migration ran".
      for (const e of entries.slice(0, entries.findIndex((x) => x.tag === o.migration))) expect([e.tag, o.name, rx.test(read(`${M}${e.tag}.sql`))]).toEqual([e.tag, o.name, false]);
    }
    // The probe reads the catalog only (no V2 table or function is called) and names every object.
    expect(PRODUCTION_PROBE).toContain("pg_catalog.pg_class");
    expect(PRODUCTION_PROBE).toContain("pg_catalog.pg_proc");
    for (const o of V2_REQUIRED_OBJECTS) expect(PRODUCTION_PROBE).toContain(`'${o.schema}', '${o.name}'`);
    expect(PRODUCTION_PROBE).not.toMatch(/\bfrom\s+teka_(v2|v2_pilot|v2_release|superadmin)\./i);
  });

  afterEach(() => {
    vi.resetModules();
    vi.doUnmock("@/server/config/env");
    vi.doUnmock("@/server/db/client");
  });

  it("concurrent probes share ONE pool checkout; a reused result costs none; a stuck probe blocks new checkouts until it ends", async () => {
    let connects = 0;
    let release: (() => void) | null = null;
    const client = {
      query: vi.fn((q: string) => {
        if (q === "select 1 as ok") return new Promise((resolve) => (release = () => resolve({ rows: [{ ok: 1 }] })));
        return Promise.resolve({ rows: [] });
      }),
      release: vi.fn(),
    };
    vi.doMock("@/server/config/env", () => ({ getEnv: () => ({ tekaEnv: "test" }) }));
    vi.doMock("@/server/db/client", () => ({
      getDbHandle: () => ({
        pool: {
          connect: () => {
            connects++;
            return Promise.resolve(client);
          },
        },
      }),
    }));
    const health = await import("@/server/health");
    health.resetReadinessForTests();
    let t = 1_000;
    const now = () => t;
    const burst = Array.from({ length: 50 }, () => health.checkReadiness(50, now));
    // The answer times out (50 ms) while the probe is still running.
    expect(await Promise.all(burst)).toEqual(Array.from({ length: 50 }, () => false));
    expect(connects).toBe(1);
    t += 5_000;
    // The earlier probe still holds its checkout: "not ready" at once, no new checkout.
    expect(await health.checkReadiness(50, now)).toBe(false);
    expect(connects).toBe(1);
    (release as unknown as () => void)();
    await new Promise((r) => setTimeout(r, 10));
    t += 5_000;
    const second = health.checkReadiness(1_000, now);
    await new Promise((r) => setTimeout(r, 10));
    (release as unknown as () => void)();
    expect(await second).toBe(true);
    expect(connects).toBe(2);
    expect(await health.checkReadiness(1_000, now)).toBe(true);
    expect(connects).toBe(2);
    // Every probe ran in a read-only transaction with a server-side statement timeout.
    const statements = client.query.mock.calls.map((c) => c[0]);
    expect(statements.filter((s) => s === "begin read only")).toHaveLength(2);
    expect(statements.filter((s) => /^set local statement_timeout = \d+$/.test(s))).toHaveLength(2);
  });
});

describe("the production operator command line (run-lib.ts)", () => {
  const usage = (argv: string[]) => {
    try {
      parseCommand(argv);
      return "ok";
    } catch (e) {
      return e instanceof ProductionDbError ? e.code : "other";
    }
  };

  it("accepts exactly the documented forms", () => {
    expect(parseCommand(["verify"])).toEqual({ op: "verify" });
    expect(parseCommand(["migrate", "--fresh", "--expect-final-tag", "0026_v2_release"])).toEqual({ op: "migrate", fresh: true, expectFinalTag: "0026_v2_release", acceptChangedApplied: [] });
    expect(parseCommand(["migrate", `--backup-sha256=${"a".repeat(64)}`, "--expect-final-tag=0026_v2_release"])).toEqual({
      op: "migrate",
      fresh: false,
      backup: "a".repeat(64),
      expectFinalTag: "0026_v2_release",
      acceptChangedApplied: [],
    });
    expect(parseCommand(["migrate", `--backup-sha256=${"a".repeat(64)}`, "--expect-final-tag", "0027_v2_calendar_learning_days", "--accept-changed-applied=0026_v2_release,0025_v2_pilot"])).toMatchObject({
      acceptChangedApplied: ["0026_v2_release", "0025_v2_pilot"],
    });
    expect(parseCommand(["seal"])).toEqual({ op: "seal", execute: false });
    expect(parseCommand(["seal", "--execute"])).toEqual({ op: "seal", execute: true });
    expect(parseCommand(["provision-role", "--role", "editorial_owner", "--reason", "Lancement", "--operator", "owner"])).toEqual({
      op: "provision-role",
      execute: false,
      role: "editorial_owner",
      reason: "Lancement",
      operator: "owner",
    });
  });

  it("refuses duplicate, conflicting, misplaced and unknown options before any connection", () => {
    for (const argv of [
      ["migrate", "--fresh", "--fresh", "--expect-final-tag", "0026_v2_release"],
      ["migrate", "--fresh", `--backup-sha256=${"a".repeat(64)}`, "--expect-final-tag", "0026_v2_release"],
      ["migrate", `--backup-sha256=${"a".repeat(64)}`, `--backup-sha256=${"b".repeat(64)}`, "--expect-final-tag", "0026_v2_release"],
      ["migrate", "--backup-sha256=ABC", "--expect-final-tag", "0026_v2_release"],
      ["migrate", "--expect-final-tag", "0026_v2_release"],
      ["migrate"],
      // Review R-02: the target pin is required, well-formed and given once.
      ["migrate", "--fresh"],
      ["migrate", `--backup-sha256=${"a".repeat(64)}`],
      ["migrate", "--fresh", "--expect-final-tag"],
      ["migrate", "--fresh", "--expect-final-tag", "--fresh"],
      ["migrate", "--fresh", "--expect-final-tag", "latest"],
      ["migrate", "--fresh", "--expect-final-tag=0026_V2; drop"],
      ["migrate", "--fresh", "--expect-final-tag", "0026_v2_release", "--expect-final-tag=0027_v2_calendar_learning_days"],
      ["verify", "--expect-final-tag", "0026_v2_release"],
      // Second review R1: the override is a well-formed, duplicate-free tag list, migrate with a backup only.
      ["migrate", "--fresh", "--expect-final-tag", "0026_v2_release", "--accept-changed-applied=0025_v2_pilot"],
      ["migrate", `--backup-sha256=${"a".repeat(64)}`, "--expect-final-tag", "0026_v2_release", "--accept-changed-applied="],
      ["migrate", `--backup-sha256=${"a".repeat(64)}`, "--expect-final-tag", "0026_v2_release", "--accept-changed-applied=all"],
      ["migrate", `--backup-sha256=${"a".repeat(64)}`, "--expect-final-tag", "0026_v2_release", "--accept-changed-applied=0025_v2_pilot,0025_v2_pilot"],
      ["migrate", `--backup-sha256=${"a".repeat(64)}`, "--expect-final-tag", "0026_v2_release", "--accept-changed-applied"],
      ["verify", "--accept-changed-applied=0025_v2_pilot"],
      ["verify", "--execute"],
      ["curriculum", "--fresh"],
      ["seal", "--execute", "--execute"],
      ["seal", "--fresh"],
      ["provision-role", "--role", "editorial_owner", "--reason", "x"],
      ["provision-role", "--role", "editorial_owner", "--role", "superadmin", "--reason", "x", "--operator", "y"],
      ["provision-role", "--role", "--reason", "x", "--operator", "y"],
      ["provision-role", "--email", "a@b.c", "--role", "editorial_owner", "--reason", "x", "--operator", "y"],
      ["drop"],
      [],
    ]) {
      expect([argv.join(" "), usage(argv)]).toEqual([argv.join(" "), "usage"]);
    }
  });

  it("pins the migration target before any change (review R-02)", () => {
    const j = [
      { tag: "0025_v2_pilot", when: 25, hash: "h25" },
      { tag: "0026_v2_release", when: 26, hash: "h26" },
      { tag: "0027_v2_calendar_learning_days", when: 27, hash: "h27" },
    ];
    const code = (f: () => unknown) => {
      try {
        f();
        return "ok";
      } catch (e) {
        return e instanceof ProductionDbError ? e.code : "other";
      }
    };
    // This tree carries 0027: a release authorized for 0026 is refused, whatever the database holds.
    expect(code(() => planMigrationTarget(j, [{ hash: "h25", createdAt: 25 }], "0026_v2_release"))).toBe("target_mismatch");
    expect(code(() => planMigrationTarget(j, [], "0026_v2_release"))).toBe("target_mismatch");
    expect(code(() => planMigrationTarget(j.slice(0, 2), [{ hash: "h25", createdAt: 25 }], "0027_v2_calendar_learning_days"))).toBe("target_mismatch");
    // Exact pin: the pending list and the head.
    expect(planMigrationTarget(j, [{ hash: "h25", createdAt: 25 }], "0027_v2_calendar_learning_days")).toEqual({
      pending: ["0026_v2_release", "0027_v2_calendar_learning_days"],
      head: "0027_v2_calendar_learning_days",
      digestMismatches: [],
    });
    expect(planMigrationTarget(j.slice(0, 2), [{ hash: "h25", createdAt: 25 }, { hash: "h26", createdAt: 26 }], "0026_v2_release")).toEqual({ pending: [], head: "0026_v2_release", digestMismatches: [] });
    // A database migration unknown to the journal (a head past the tag) is refused.
    expect(code(() => planMigrationTarget(j.slice(0, 2), [{ hash: "h27", createdAt: 27 }], "0026_v2_release"))).toBe("target_mismatch");
    // Second review R1: a changed applied file is refused unless EXACTLY its tags are accepted.
    expect(code(() => planMigrationTarget(j.slice(0, 2), [{ hash: "other", createdAt: 25 }], "0026_v2_release"))).toBe("digest_mismatch");
    expect(planMigrationTarget(j.slice(0, 2), [{ hash: "other", createdAt: 25 }], "0026_v2_release", ["0025_v2_pilot"])).toEqual({ pending: ["0026_v2_release"], head: "0026_v2_release", digestMismatches: ["0025_v2_pilot"] });
    expect(code(() => planMigrationTarget(j, [{ hash: "x", createdAt: 25 }, { hash: "y", createdAt: 26 }], "0027_v2_calendar_learning_days", ["0025_v2_pilot"]))).toBe("digest_mismatch");
    expect(planMigrationTarget(j, [{ hash: "x", createdAt: 25 }, { hash: "y", createdAt: 26 }], "0027_v2_calendar_learning_days", ["0026_v2_release", "0025_v2_pilot"]).pending).toEqual(["0027_v2_calendar_learning_days"]);
    expect(code(() => planMigrationTarget(j, [{ hash: "h25", createdAt: 25 }], "0027_v2_calendar_learning_days", ["0025_v2_pilot"]))).toBe("digest_mismatch");
    // Second review R2: nothing pending and the head itself changed: refused at planning time, even with the override.
    expect(code(() => planMigrationTarget(j.slice(0, 2), [{ hash: "h25", createdAt: 25 }, { hash: "old", createdAt: 26 }], "0026_v2_release", ["0026_v2_release"]))).toBe("digest_mismatch");
    // Second review R6: the last journal entry must carry the greatest timestamp.
    expect(code(() => planMigrationTarget([{ tag: "0025_v2_pilot", when: 30, hash: "h25" }, { tag: "0026_v2_release", when: 26, hash: "h26" }], [], "0026_v2_release"))).toBe("target_mismatch");
    expect(code(() => planMigrationTarget([{ tag: "0025_v2_pilot", when: 26, hash: "h25" }, { tag: "0026_v2_release", when: 26, hash: "h26" }], [], "0026_v2_release"))).toBe("target_mismatch");
    // After the run: the head must be the expected tag, by created_at and digest.
    expect(code(() => assertMigrationHead(j, [{ hash: "h25", createdAt: 25 }, { hash: "h26", createdAt: 26 }], "0026_v2_release"))).toBe("ok");
    expect(code(() => assertMigrationHead(j, [{ hash: "h25", createdAt: 25 }, { hash: "h26", createdAt: 26 }, { hash: "h27", createdAt: 27 }], "0026_v2_release"))).toBe("target_mismatch");
    expect(code(() => assertMigrationHead(j, [{ hash: "x", createdAt: 26 }], "0026_v2_release"))).toBe("target_mismatch");
    expect(code(() => assertMigrationHead(j, [], "0026_v2_release"))).toBe("target_mismatch");
  });

  it("the repository journal ends at the tag the runbooks pin (a new migration must update them deliberately)", () => {
    const journal = JSON.parse(read("src/server/db/migrations/meta/_journal.json")) as { entries: { tag: string }[] };
    const last = journal.entries.at(-1)!.tag;
    // V2 Phase 07-B.1 appends 0028 and V2 Phase 07-C 0029 (prepared only; the production runbooks still pin 0027 until an
    // owner-authorized release adopts them).
    // TEKA-V2-P07C appends 0030 (local Superadmin console; prepared only, production runbooks unchanged).
    // TEKA-V2-P07D.1 appends 0031 (not-assessed side table, TD-32; prepared only, production runbooks unchanged).
    // TEKA-V2-P09A appends 0032 (pilot programme table; prepared only, production runbooks unchanged).
    // TEKA-V2-P10A appends 0033 (pilot programme window up to one school year; prepared only).
    expect(last).toBe("0033_v2_programme_school_year");
    expect(read("scripts/db/production/run.ts")).toContain("planMigrationTarget(journal, await readApplied(client), cmd.expectFinalTag, cmd.acceptChangedApplied)");
  });

  it("the failure line never carries a driver message, detail or parameter", () => {
    const pgError = Object.assign(new Error("duplicate key value violates unique constraint; Key (email)=(owner@example.org)"), { code: "23505", constraint: "auth_user_email_unique", detail: "owner@example.org" });
    const line = failureLine(pgError);
    expect(line).toBe("[production-db] failed (Error, sqlstate 23505, constraint auth_user_email_unique): details withheld");
    expect(failureLine(Object.assign(new Error("x"), { code: "23514", constraint: "Bad Name; drop" }))).toBe("[production-db] failed (Error, sqlstate 23514): details withheld");
    expect(failureLine("raw")).toBe("[production-db] failed (Error): details withheld");
  });

  it("every production first-role refusal code has a static message", () => {
    const src = read("scripts/db/production/purpose-lib.ts");
    for (const m of src.matchAll(/new EditorialProvisionRefused\("([a-z_]+)"/g)) expect([m[1], Object.hasOwn(PRODUCTION_ROLE_MESSAGES, m[1]!)]).toEqual([m[1], true]);
  });
});

describe("the production first-role procedure (pure validation)", () => {
  const base = { email: "owner@example.org", role: "editorial_owner", reason: "Lancement", operator: "owner", execute: false };
  const code = (i: Partial<typeof base> & { confirm?: string; participation?: string }) => {
    try {
      validateProductionRoleInput({ ...base, ...i });
      return "ok";
    } catch (e) {
      return (e as { code?: string }).code ?? "other";
    }
  };

  it("roles, addresses, confirmation and participation", () => {
    expect(PRODUCTION_ROLES).toEqual(["editorial_owner", "pedagogical_admin", "superadmin"]);
    expect(code({})).toBe("ok");
    expect(code({ email: "owner@exemple.test" })).toBe("fictional_in_canonical");
    expect(code({ email: "two words@example.org" })).toBe("invalid_address");
    expect(code({ role: "household_owner" })).toBe("role_not_provisionable");
    expect(code({ reason: " " })).toBe("reason_required");
    expect(code({ execute: true })).toBe("confirmation_mismatch");
    expect(code({ execute: true, confirm: "OWNER@example.org" })).toBe("participation_not_attested");
    expect(code({ execute: true, confirm: "OWNER@example.org", participation: PARTICIPATION_STATEMENT })).toBe("ok");
  });

  it("the command reads the address at the terminal only and never prints it; the production image ships the libraries only", () => {
    const run = read("scripts/db/production/run.ts");
    expect(run).toContain("if (!process.stdin.isTTY || !process.stdout.isTTY)");
    expect(run).not.toMatch(/--email|console\.\w+\([^)]*email/);
    const docker = read("Dockerfile");
    const start = docker.indexOf("FROM base AS production-migrator");
    expect(start).toBeGreaterThan(0);
    const prod = docker.slice(start);
    expect(prod).toContain("COPY --from=migrator-deps /app/node_modules ./node_modules");
    expect(prod).toContain("COPY scripts/operator/provision-editorial-lib.ts scripts/operator/seal-purpose-lib.ts scripts/operator/safe-output.ts scripts/operator/tty.ts ./scripts/operator/");
    expect(prod).not.toMatch(/COPY scripts\/operator\/(provision-editorial|provision-staff|seal-purpose|authorize-mfa-replacement|prepare-rehearsal-db)\.ts/);
    expect(prod).not.toMatch(/COPY scripts\/operator \.|db:bootstrap|scripts\/db\/bootstrap/);
  });
});

describe("the mail SDK stays out of the bundles and is traced for the standalone runtime", () => {
  it("next.config.ts externalises exactly the Resend SDK; the scan requires the standalone trace", () => {
    expect(read("next.config.ts")).toContain('serverExternalPackages: ["resend"]');
    const scan = read("scripts/test/mail-bundle-scan.ts");
    expect(scan.replace(/\s+/g, " ")).toContain(
      "Object.keys(clientHits).length === 0 && serverSdk === 0 && standalonePresent && standaloneResendTraced === true && standaloneEmbeddedSdk === 0 && standaloneResendAliasesOk === true;",
    );
  });
});

describe("production compose: the editorial pair (owner decision 2026-11-21)", () => {
  it("passes exactly the pair productionEditorialIssues accepts, once each, in the web service environment", () => {
    const text = readFileSync(new URL("../../deploy/ovh/compose.production.yaml", import.meta.url), "utf8");
    const env: Record<string, string> = {};
    for (const m of text.matchAll(/^ {6}(TEKA_EDITORIAL_[A-Z_]+): (.+)$/gm)) {
      expect(env[m[1]!]).toBeUndefined();
      env[m[1]!] = m[2]!;
    }
    expect(Object.keys(env).sort()).toEqual(["TEKA_EDITORIAL_CANONICAL_CONFIRM", "TEKA_EDITORIAL_FEATURE"]);
    expect(env).toEqual({ TEKA_EDITORIAL_FEATURE: PRODUCTION_EDITORIAL.feature, TEKA_EDITORIAL_CANONICAL_CONFIRM: PRODUCTION_EDITORIAL.confirmation });
    expect(productionEditorialIssues(env)).toEqual([]);
  });
});

/**
 * OVH production readiness S3 (migration 0023): pure rules and static pins. The SQL behaviour is real-PG
 * (tests/integration/production-purpose.test.ts, lab cluster only).
 */
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { failureLine, parseCommand, PRODUCTION_ROLE_MESSAGES } from "../../scripts/db/production/run-lib";
import { PRODUCTION_ROLES, validateProductionRoleInput } from "../../scripts/db/production/purpose-lib";
import { ProductionDbError, readMigratorSettings } from "../../scripts/db/production/production-db";
import { PARTICIPATION_STATEMENT } from "../../scripts/operator/provision-editorial-lib";
import { PRODUCTION_DATABASE, PRODUCTION_EDITORIAL, productionEditorialIssues, refusedEnvironmentIssues } from "@/server/config/production";
import { CANONICAL_PRODUCTION_CONFIRMATION, CANONICAL_PRODUCTION_DATABASE, expectedPurposeClass, parseEditorialMode } from "@/server/editorial/config";
import { EXPECTED_SCHEMA_RELEASE, productionReady, type ReadinessFacts } from "@/server/health";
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

  it("the journal appends exactly 0023 after 0022; its snapshot is 0022's schema with a new id chained to it", () => {
    const j = (JSON.parse(read(`${M}meta/_journal.json`)) as { entries: { idx: number; version: string; when: number; tag: string; breakpoints: boolean }[] }).entries;
    expect(j).toHaveLength(24);
    expect(j[23]).toEqual({ idx: 23, version: "7", when: j[23]!.when, tag: "0023_production_purpose", breakpoints: true });
    expect(j[23]!.when).toBeGreaterThan(j[22]!.when);
    const s22 = JSON.parse(read(`${M}meta/0022_snapshot.json`)) as Record<string, unknown>;
    const s23 = JSON.parse(read(`${M}meta/0023_snapshot.json`)) as Record<string, unknown>;
    expect({ ...s23, id: null, prevId: null }).toEqual({ ...s22, id: null, prevId: null });
    expect([s23.prevId === s22.id, s23.id !== s22.id]).toEqual([true, true]);
  });

  it("the readiness schema level is the last journal tag AND the SQL constant", () => {
    const j = (JSON.parse(read(`${M}meta/_journal.json`)) as { entries: { tag: string }[] }).entries;
    expect(EXPECTED_SCHEMA_RELEASE).toBe(j[j.length - 1]!.tag);
    expect(read(`${M}0023_production_purpose.sql`)).toContain(`SELECT '${EXPECTED_SCHEMA_RELEASE}'::text`);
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
  const good: ReadinessFacts = { database: "teka_production", currentUser: "teka_app", sessionUser: "teka_app", privileged: false, purposeClass: "canonical_production", schemaRelease: EXPECTED_SCHEMA_RELEASE };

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
    ];
    for (const b of bad) expect([b, productionReady({ ...good, ...b })]).toEqual([b, false]);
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
    expect(parseCommand(["migrate", "--fresh"])).toEqual({ op: "migrate", fresh: true });
    expect(parseCommand(["migrate", `--backup-sha256=${"a".repeat(64)}`])).toEqual({ op: "migrate", fresh: false, backup: "a".repeat(64) });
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
      ["migrate", "--fresh", "--fresh"],
      ["migrate", "--fresh", `--backup-sha256=${"a".repeat(64)}`],
      ["migrate", `--backup-sha256=${"a".repeat(64)}`, `--backup-sha256=${"b".repeat(64)}`],
      ["migrate", "--backup-sha256=ABC"],
      ["migrate"],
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

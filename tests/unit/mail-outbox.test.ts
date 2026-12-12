/**
 * Phase 3D.1 outbox, pure parts (no database): the keyed one-way digests that bind a staged
 * job to its recipient and to its whole rendered payload, and static checks of the authored
 * migration 0016 (no token / address / body column, no SECURITY DEFINER, no DELETE for the
 * runtime role, the 23-hour window and the earlier journal untouched). The real-PostgreSQL
 * behaviour is in tests/integration/mail-outbox.test.ts.
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { MAIL_TEMPLATE_VERSION } from "@/server/mail/catalog";
import { freezeMail } from "@/server/mail/delivery";
import { payloadDigest, recipientDigest } from "@/server/mail/outbox";
import { fictionalAddress, LOCAL_FROM, LOCAL_ORIGIN, PRODUCTION_ORIGIN } from "../support/mail-fixtures";

const ROOT = path.resolve(import.meta.dirname, "../..");
const SQL = readFileSync(path.join(ROOT, "src/server/db/migrations/0016_mail_outbox.sql"), "utf8");
const SECRET_A = "a".repeat(48);
const SECRET_B = "b".repeat(48);

describe("binding digests", () => {
  it("are keyed, deterministic, hex, and never contain the address", () => {
    const to = fictionalAddress();
    const d = recipientDigest(SECRET_A, to);
    expect(d).toMatch(/^[0-9a-f]{64}$/);
    expect(recipientDigest(SECRET_A, to)).toBe(d);
    expect(recipientDigest(SECRET_B, to) === d).toBe(false);
    expect(recipientDigest(SECRET_A, fictionalAddress()) === d).toBe(false);
    expect(d.includes(to.split("@")[0]!)).toBe(false);
  });

  it("the payload digest changes with ANY rendered field (recipient, sender, rendering mode, kind)", () => {
    const to = fictionalAddress();
    const ctx = { origin: LOCAL_ORIGIN, mode: "local" as const };
    const base = freezeMail({ kind: "security_notice", to, notice: "sessions_revoked" }, ctx, LOCAL_FROM);
    const d = payloadDigest(SECRET_A, base);
    // Independent of the dispatch id / idempotency key (they are not part of the payload).
    expect(payloadDigest(SECRET_A, freezeMail({ kind: "security_notice", to, notice: "sessions_revoked" }, ctx, LOCAL_FROM))).toBe(d);
    const variants = [
      freezeMail({ kind: "security_notice", to: fictionalAddress(), notice: "sessions_revoked" }, ctx, LOCAL_FROM),
      freezeMail({ kind: "security_notice", to, notice: "sessions_revoked" }, ctx, "Autre <x@teka-local.test>"),
      // A notice carries no link, so the origin is not part of its payload; the mode (footer) is.
      freezeMail({ kind: "security_notice", to, notice: "sessions_revoked" }, { origin: PRODUCTION_ORIGIN, mode: "production" }, LOCAL_FROM),
      freezeMail({ kind: "security_notice", to, notice: "mfa_enrolled" }, ctx, LOCAL_FROM),
      freezeMail({ kind: "password_changed", to }, ctx, LOCAL_FROM),
    ];
    for (const v of variants) expect(payloadDigest(SECRET_A, v) === d).toBe(false);
    // Any other version label (the historical teka-mail-v1 since Phase 4 A2, or a later one) changes the digest.
    for (const other of ["teka-mail-v1", "teka-mail-v3"]) expect([other, payloadDigest(SECRET_A, { ...base, templateVersion: other }) === d]).toEqual([other, false]);
    expect(base.templateVersion).toBe(MAIL_TEMPLATE_VERSION);
    expect(MAIL_TEMPLATE_VERSION).toBe("teka-mail-v2");
  });
});

describe("authored migration 0016 (static review aids; NOT applied by this suite)", () => {
  const ddl = SQL.slice(SQL.indexOf('CREATE TABLE "mail_outbox"'), SQL.indexOf("--> statement-breakpoint"));
  it("stores no address, link, token, subject or body column", () => {
    const columns = [...ddl.matchAll(/^\s+"([a-z_]+)" /gm)].map((m) => m[1]);
    expect(columns.length).toBe(22);
    // The lease's claim_token and the derived idempotency_key are the only "token"/"key" names: opaque, not mail content.
    const opaque = new Set(["idempotency_key", "claim_token"]);
    for (const c of columns) expect([c, /email|address|url|link|token|subject|body|html|text|secret|key$/.test(c ?? "") && !opaque.has(c ?? "")]).toEqual([c, false]);
  });

  it("has no SECURITY DEFINER, no new role, no DELETE/TRUNCATE grant, no RLS, and enforces the 23-hour window", () => {
    // Executable SQL only (comments and the self-check's message strings mention these words).
    const code = SQL.split("\n")
      .filter((l) => !l.trimStart().startsWith("--"))
      .join("\n")
      .replace(/'[^']*'/g, "''");
    expect([...code.matchAll(/CREATE FUNCTION[\s\S]*?\$\$/g)].length).toBe(3);
    expect(code).not.toMatch(/SECURITY\s+DEFINER/i);
    expect(code).not.toMatch(/CREATE ROLE|ALTER ROLE|OWNER TO/i);
    expect(code).not.toMatch(/GRANT[^;]*\b(DELETE|TRUNCATE|REFERENCES|TRIGGER|ALL)\b[^;]*TO teka_app/i);
    expect(code).not.toMatch(/ENABLE ROW LEVEL SECURITY/i);
    expect(SQL).toContain("now_ts >= OLD.created_at + interval '23 hours'");
    expect(SQL).toContain("mail_outbox_uncertainty_sticky");
    expect(SQL).toContain("mail_outbox_lease_expired");
  });

  it("every CHECK of the generated snapshot appears verbatim in the SQL (schema, snapshot and SQL agree)", () => {
    const snap = JSON.parse(readFileSync(path.join(ROOT, "src/server/db/migrations/meta/0016_snapshot.json"), "utf8")) as {
      tables: Record<string, { checkConstraints: Record<string, { name: string; value: string }> }>;
    };
    const checks = Object.values(snap.tables["public.mail_outbox"]!.checkConstraints);
    expect(checks.length).toBe(18);
    for (const c of checks) expect([c.name, ddl.includes(`CONSTRAINT "${c.name}" CHECK (${c.value})`)]).toEqual([c.name, true]);
  });

  it("binding and lease CHECKs cannot evaluate to UNKNOWN (Root D1-OUTBOX-BINDING-NULL / D1-OUTBOX-PARTIAL-LEASE)", () => {
    const shape = ddl.slice(ddl.indexOf('"mail_outbox_outbox_shape"'), ddl.indexOf('"mail_outbox_ledger_shape"'));
    for (const col of ["user_id", "recipient_digest", "payload_digest"]) expect(shape).toContain(`"mail_outbox"."${col}" is not null`);
    // Each digest regex is preceded by its own IS NOT NULL (false AND unknown = false).
    expect(shape).toMatch(/"recipient_digest" is not null and "mail_outbox"\."recipient_digest" ~/);
    expect(shape).toMatch(/"payload_digest" is not null and "mail_outbox"\."payload_digest" ~/);
    expect(ddl).toContain(
      `CONSTRAINT "mail_outbox_lease_pairing" CHECK (case when "mail_outbox"."status" = 'claimed' then "mail_outbox"."claim_token" is not null and "mail_outbox"."lease_until" is not null else "mail_outbox"."claim_token" is null and "mail_outbox"."lease_until" is null end)`,
    );
    expect(ddl).toMatch(/"mail_outbox_provider_message_id_check" CHECK \([^\n]*"mail_outbox"\."provider" is not null and "mail_outbox"\."provider" = 'resend'/);
  });

  it("the guard triggers decide every time rule on a FRESH clock (clock_timestamp read after the row lock), never statement_timestamp (Root D1-OUTBOX-FRESH-CLOCK)", () => {
    // Section B (hand-written), executable lines only; section A's column DEFAULT now() is overwritten by the insert guard.
    const code = SQL.slice(SQL.indexOf("-- B. Hand-written"))
      .split("\n")
      .filter((l) => !l.trimStart().startsWith("--"))
      .join("\n");
    expect(code).toContain("now_ts timestamptz := pg_catalog.clock_timestamp();");
    expect(code).toContain("NEW.created_at := pg_catalog.clock_timestamp();");
    expect(code).not.toMatch(/statement_timestamp\(\)|\bnow\(\)|current_timestamp|transaction_timestamp/i);
    expect(code).toContain("OLD.lease_until <= now_ts");
    expect(code).toContain("NEW.not_before := GREATEST(NEW.not_before, now_ts);");
  });

  it("appends exactly one journal entry after the frozen sixteen (then only the reviewed Phase 3D.2 and Phase 3E entries)", () => {
    const journal = JSON.parse(readFileSync(path.join(ROOT, "src/server/db/migrations/meta/_journal.json"), "utf8")) as { entries: { idx: number; tag: string }[] };
    expect(journal.entries[15]!.tag).toBe("0015_learning_reference_guards");
    expect(journal.entries[16]).toMatchObject({ idx: 16, tag: "0016_mail_outbox" });
    // Phase 3D.2: nothing between 0016 and the two editorial migrations and their forward 0019; Phase 3E E1: the
    // reviewed forward 0020 (lesson rules v2, authored); Phase 3E A2: the forward 0021 (effective rules, authored);
    // Phase 3E B/C/D: the forward 0022 (canonical readiness, authored); OVH S3: the forward 0023 (production purpose);
    // V2 Phase 02: exactly one additive 0024 (separate V2 schema; pinned in tests/unit/production-purpose.test.ts),
    // then V2 Phase 03: exactly one additive 0025_v2_pilot (separate schema teka_v2_pilot), nothing after it.
    expect(journal.entries).toHaveLength(34);
    expect(journal.entries[26]).toMatchObject({ idx: 26, tag: "0026_v2_release" });
    expect(journal.entries[27]).toMatchObject({ idx: 27, tag: "0027_v2_calendar_learning_days" });
    expect(journal.entries[28]).toMatchObject({ idx: 28, tag: "0028_v2_resume_and_history" });
    expect(journal.entries[29]).toMatchObject({ idx: 29, tag: "0029_v2_security_admin" });
    expect(journal.entries[30]).toMatchObject({ idx: 30, tag: "0030_v2_superadmin_console" });
    expect(journal.entries[31]).toMatchObject({ idx: 31, tag: "0031_v2_not_assessed" });
    expect(journal.entries[32]).toMatchObject({ idx: 32, tag: "0032_v2_pilot_programme" });
    expect(journal.entries[33]).toMatchObject({ idx: 33, tag: "0033_v2_programme_school_year" });
    expect(journal.entries[24]).toMatchObject({ idx: 24 });
    expect(journal.entries[24]!.tag).toMatch(/^0024_[a-z0-9_]*v2[a-z0-9_]*$/);
    expect(journal.entries[24]!.tag).toBe("0024_v2_foundations");
    expect(journal.entries[25]).toMatchObject({ idx: 25, tag: "0025_v2_pilot" });
    expect(journal.entries.slice(17, 24).map((e) => e.tag)).toEqual([
      "0017_editorial_workflow",
      "0018_editorial_roles_and_functions",
      "0019_editorial_withdraw_record_variable",
      "0020_editorial_lesson_rules_v2",
      "0021_editorial_lesson_rules_effective",
      "0022_editorial_canonical_readiness",
      "0023_production_purpose",
    ]);
  });
});

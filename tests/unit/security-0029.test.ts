/**
 * Phase 07-C security stream: identity of the 0029 emergency down script, the journal/snapshot chain of 0029, and the
 * pure parts of the Superadmin security API (audit filters, refusal mapping).
 */
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { adminRefusal, parseAuditFilters } from "@/server/admin/security";

const root = path.resolve(import.meta.dirname, "../..");
const mig = (f: string) => path.join(root, "src/server/db/migrations", f);

describe("docs/v2-phase07c/security/rollback-0029.sql identifies 0029 by its digest", () => {
  it("the hash literal is the SHA-256 of the 0029 file and every created_at is the journal 'when' of 0029", () => {
    const sql = readFileSync(mig("0029_v2_security_admin.sql"), "utf8");
    const down = readFileSync(path.join(root, "docs/v2-phase07c/security/rollback-0029.sql"), "utf8");
    const journal = JSON.parse(readFileSync(mig("meta/_journal.json"), "utf8")) as { entries: { idx: number; tag: string; when: number }[] };
    expect(down.match(/'([0-9a-f]{64})'/g)).toEqual([`'${createHash("sha256").update(sql).digest("hex")}'`]);
    const e = journal.entries.find((x) => x.tag === "0029_v2_security_admin")!;
    expect(e.idx).toBe(29);
    expect(down.match(/created_at = (\d+)/g)?.every((m) => m === `created_at = ${e.when}`)).toBe(true);
  });

  it("rollback-0030.sql (07-C review): the hash literal is the SHA-256 of 0030 and every created_at is 0030's 'when'", () => {
    const sql = readFileSync(mig("0030_v2_superadmin_console.sql"), "utf8");
    const down = readFileSync(path.join(root, "docs/v2-phase07c/superadmin/rollback-0030.sql"), "utf8");
    const journal = JSON.parse(readFileSync(mig("meta/_journal.json"), "utf8")) as { entries: { idx: number; tag: string; when: number }[] };
    expect(down.match(/'([0-9a-f]{64})'/g)).toEqual([`'${createHash("sha256").update(sql).digest("hex")}'`]);
    const e = journal.entries.find((x) => x.tag === "0030_v2_superadmin_console")!;
    expect(e.idx).toBe(30);
    expect(down.match(/created_at = (\d+)/g)?.every((m) => m === `created_at = ${e.when}`)).toBe(true);
    expect(down).toMatch(/not exactly at migration 0030/);
  });

  it("the 0029 snapshot chains to 0028 and records no table change (functions, triggers and grants are not in snapshots)", () => {
    const s28 = JSON.parse(readFileSync(mig("meta/0028_snapshot.json"), "utf8")) as Record<string, unknown>;
    const s29 = JSON.parse(readFileSync(mig("meta/0029_snapshot.json"), "utf8")) as Record<string, unknown>;
    expect(s29.prevId).toBe(s28.id);
    expect({ ...s29, id: null, prevId: null }).toEqual({ ...s28, id: null, prevId: null });
  });
});

describe("Superadmin security API (pure parts)", () => {
  it("audit filters: defaults, bounds and refusals", () => {
    expect(parseAuditFilters(new URLSearchParams(""))).toEqual({ ok: true, filters: { before: null, limit: 50, actionPrefix: null, outcome: null, since: null, until: null } });
    for (const bad of ["limit=0", "limit=101", "limit=abc", "before=0", "action=Admin", "outcome=ok", "since=2026-12-08", "foo=1", "limit=1&limit=2", "since=0000-01-01T00:00:00Z", "until=1999-12-31T23:59:59Z"]) {
      expect([bad, parseAuditFilters(new URLSearchParams(bad)).ok]).toEqual([bad, false]);
    }
    expect(parseAuditFilters(new URLSearchParams("before=42&limit=100&action=admin.&outcome=denied&since=2026-12-01T00:00:00Z&until=2026-12-09T00:00:00%2B01:00")).ok).toBe(true);
  });

  it("every SQL refusal status maps to a fixed problem; success statuses are not refusals; anything else is a 500", async () => {
    const pairs: [string, number, string][] = [
      ["unauthenticated", 401, "unauthenticated"],
      ["forbidden", 403, "forbidden"],
      ["mfa_required", 403, "mfa_required"],
      ["not_found", 404, "not_found"],
      ["invalid_reason", 422, "validation_failed"],
      ["invalid_filter", 400, "validation_failed"],
      ["already_revoked", 409, "staff_grant_already_revoked"],
      ["last_superadmin", 409, "last_superadmin"],
      ["step_up_required", 403, "step_up_required"],
      ["surprise", 500, "internal_error"],
    ];
    for (const [s, status, code] of pairs) {
      const r = adminRefusal(s, "req_test")!;
      expect([s, r.status, ((await r.json()) as { code: string }).code]).toEqual([s, status, code]);
    }
    expect([adminRefusal("ok", "r"), adminRefusal("revoked", "r")]).toEqual([null, null]);
  });
});

describe("07-C fresh review M1: audit filter offsets stay within PostgreSQL's ±15:59", () => {
  it("+20:00 is refused before SQL; +14:00 and -12:00 pass", () => {
    expect(parseAuditFilters(new URLSearchParams({ since: "2026-01-01T00:00+20:00" })).ok).toBe(false);
    expect(parseAuditFilters(new URLSearchParams({ since: "2026-01-01T00:00+14:00" })).ok).toBe(true);
    expect(parseAuditFilters(new URLSearchParams({ until: "2026-01-01T00:00-12:00" })).ok).toBe(true);
  });
});

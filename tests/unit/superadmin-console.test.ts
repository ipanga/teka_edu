/**
 * TEKA-V2-P07C local Superadmin console: pure pins.
 * - the console gate: disabled by default, "fixture" only with TEKA_ENV test / ci and a disposable database, refused in
 *   production; STAFF_FUNCTIONS_AVAILABLE is still the constant false; no deploy file sets the variable;
 * - decideAdminArea: only an MFA Superadmin identity passes, and only in fixture mode; editorial roles never do;
 * - media: production eligibility is never true (G4), synthetic placeholders are flagged, filters are strict;
 * - the review vocabulary (TS body schema AND SQL CHECKs of 0030) has no « rights cleared » / « approved » value;
 * - backup receipt parsers; readiness states.
 */
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import type { IdentityResolution } from "@/server/actor/actor";
import { parseAdminConsoleMode } from "@/server/admin/config";
import { parseReceipt, parseSteps, parseVerify } from "@/server/admin/backups";
import { ADMIN_REFUSALS, adminRefusal } from "@/server/admin/errors";
import { filterMedia, isSyntheticPlaceholder, mediaSeries, parseMediaFilters, productionBlockers, type AdminMediaAsset } from "@/server/admin/media";
import { readiness, readinessState } from "@/server/admin/programme";
import { mediaReviewBody } from "@/server/admin/routes";
import { REVIEW_DECISIONS, RIGHTS_STATUSES } from "@/server/admin/service";
import { decideAdminArea, STAFF_FUNCTIONS_AVAILABLE } from "@/server/authz/policy";

const root = join(__dirname, "..", "..");
const read = (p: string) => readFileSync(join(root, p), "utf8");
const DB = "postgres://teka_app:x@127.0.0.1:45530/teka_test_p07c_superadmin";

describe("console gate (TEKA_SUPERADMIN_CONSOLE)", () => {
  it("is disabled by default and for 'off' / empty", () => {
    expect(parseAdminConsoleMode({})).toBe("disabled");
    expect(parseAdminConsoleMode({ TEKA_SUPERADMIN_CONSOLE: "" })).toBe("disabled");
    expect(parseAdminConsoleMode({ TEKA_SUPERADMIN_CONSOLE: "off", TEKA_ENV: "production" })).toBe("disabled");
  });
  it("opens only as 'fixture' with TEKA_ENV test / ci and a strictly disposable database", () => {
    expect(parseAdminConsoleMode({ TEKA_SUPERADMIN_CONSOLE: "fixture", TEKA_ENV: "test", DATABASE_URL: DB })).toBe("fixture");
    expect(parseAdminConsoleMode({ TEKA_SUPERADMIN_CONSOLE: "fixture", TEKA_ENV: "ci", DATABASE_URL: DB })).toBe("fixture");
    expect(() => parseAdminConsoleMode({ TEKA_SUPERADMIN_CONSOLE: "fixture", TEKA_ENV: "local", DATABASE_URL: DB })).toThrow(/requires TEKA_ENV/);
    expect(() => parseAdminConsoleMode({ TEKA_SUPERADMIN_CONSOLE: "fixture", TEKA_ENV: "test", DATABASE_URL: "postgres://a:b@127.0.0.1:5432/teka_dev" })).toThrow(/disposable/);
    expect(() => parseAdminConsoleMode({ TEKA_SUPERADMIN_CONSOLE: "fixture", TEKA_ENV: "test" })).toThrow(/DATABASE_URL/);
    expect(() => parseAdminConsoleMode({ TEKA_SUPERADMIN_CONSOLE: "on", TEKA_ENV: "test", DATABASE_URL: DB })).toThrow();
    expect(() => parseAdminConsoleMode({ TEKA_SUPERADMIN_CONSOLE: "Fixture", TEKA_ENV: "test", DATABASE_URL: DB })).toThrow();
  });
  it("any value but absent / 'off' is refused in production (the app refuses to start)", () => {
    expect(() => parseAdminConsoleMode({ TEKA_SUPERADMIN_CONSOLE: "fixture", TEKA_ENV: "production" })).toThrow(/not available in production/);
    expect(read("src/server/config/env.ts").match(/parseAdminConsoleMode\(process\.env\)/g)).toHaveLength(2);
  });
  it("the release-wide constant is unchanged and no deploy file sets the console variable", () => {
    expect(STAFF_FUNCTIONS_AVAILABLE).toBe(false);
    const files: string[] = [];
    const walk = (d: string) => {
      for (const n of readdirSync(join(root, d))) {
        const p = `${d}/${n}`;
        if (statSync(join(root, p)).isDirectory()) walk(p);
        else files.push(p);
      }
    };
    walk("deploy");
    expect(files.length).toBeGreaterThan(5);
    for (const f of files) expect([f, read(f).includes("TEKA_SUPERADMIN_CONSOLE")]).toEqual([f, false]);
  });
});

const who = (staffRoles: ("superadmin" | "pedagogical_admin" | "editorial_owner")[]): IdentityResolution =>
  ({ kind: "identity", identity: { sessionId: "s", userId: "u", email: "e", status: "active", staffRoles } }) as unknown as IdentityResolution;

describe("decideAdminArea", () => {
  it("fixture: an MFA Superadmin identity passes; editorial staff and parents do not", () => {
    expect(decideAdminArea(who(["superadmin"]), "fixture")).toEqual({ allow: true });
    expect(decideAdminArea(who(["editorial_owner"]), "fixture")).toEqual({ allow: false, status: 403, code: "forbidden" });
    expect(decideAdminArea(who(["pedagogical_admin", "editorial_owner"]), "fixture")).toEqual({ allow: false, status: 403, code: "forbidden" });
    expect(decideAdminArea(who([]), "fixture")).toEqual({ allow: false, status: 403, code: "forbidden" });
  });
  it("disabled: exactly the Phase 3B refusals (a Superadmin reaches the safe « en préparation » state only)", () => {
    expect(decideAdminArea(who(["superadmin"]), "disabled")).toEqual({ allow: false, status: 403, code: "staff_functions_unavailable" });
    expect(decideAdminArea(who([]), "disabled")).toEqual({ allow: false, status: 403, code: "forbidden" });
  });
  it("denied resolutions keep their codes in both modes (no MFA = 403 mfa_required, anonymous = 401)", () => {
    for (const mode of ["fixture", "disabled"] as const) {
      expect(decideAdminArea({ kind: "denied", code: "mfa_required" }, mode)).toEqual({ allow: false, status: 403, code: "mfa_required" });
      expect(decideAdminArea({ kind: "denied", code: "unauthenticated" }, mode)).toEqual({ allow: false, status: 401, code: "unauthenticated" });
    }
  });
});

describe("media rights and review", () => {
  it("the vocabulary has no cleared / approved value, in TS and in the SQL CHECK constraints of 0030", () => {
    const all = [...REVIEW_DECISIONS, ...RIGHTS_STATUSES].join(" ");
    expect(all).not.toMatch(/clear|approved|eligible|production/);
    const sql = read("src/server/db/migrations/0030_v2_superadmin_console.sql");
    const checks = sql.split("\n").filter((l) => /media_review_event_(decision|rights)_check/.test(l) && l.includes("CHECK"));
    expect(checks).toHaveLength(2);
    for (const c of checks) expect(c).not.toMatch(/clear|approved|eligible/);
    expect(mediaReviewBody.safeParse({ mediaId: "MED2-OCT-ART-X", version: 1, sha256: "a".repeat(64), decision: "rights_cleared", rights: "unknown", note: null }).success).toBe(false);
    expect(mediaReviewBody.safeParse({ mediaId: "MED2-OCT-ART-X", version: 1, sha256: "a".repeat(64), decision: "in_review", rights: "cleared", note: null }).success).toBe(false);
    expect(mediaReviewBody.safeParse({ mediaId: "MED2-OCT-ART-X", version: 1, sha256: "a".repeat(64), decision: "in_review", rights: "unknown", note: null, extra: 1 }).success).toBe(false);
    expect(mediaReviewBody.safeParse({ mediaId: "MED2-OCT-ART-X", version: 1, sha256: "a".repeat(64), decision: "content_review_passed", rights: "evidence_received_pending_owner", note: " ok " }).data?.note).toBe("ok");
  });
  it("production eligibility always carries the G4 blocker; synthetic placeholders and unreviewed assets are flagged", () => {
    const fx = { mediaId: "MED2-OCT-ART-BELL", eligibility: "isolated_evaluation_only" };
    expect(productionBlockers(fx, null)).toEqual(["fixture_only", "not_reviewed", "rights_gate_g4_open"]);
    expect(productionBlockers(fx, { decision: "changes_requested" })).toEqual(["fixture_only", "review_not_passed", "rights_gate_g4_open"]);
    expect(productionBlockers({ mediaId: "MED2-SYNTH-F1-2", eligibility: "invited_household_pilot" }, { decision: "content_review_passed" })).toEqual(["synthetic_placeholder", "rights_gate_g4_open"]);
    expect(productionBlockers({ mediaId: "MED2-JAN-V-1", eligibility: "invited_household_pilot" }, { decision: "content_review_passed" })).toEqual(["rights_gate_g4_open"]);
    expect(isSyntheticPlaceholder("MED2-P04-ART-B4-MS-PLACE-SKY")).toBe(false);
    expect(isSyntheticPlaceholder("MED2-DSP-S")).toBe(true);
    expect([mediaSeries("MED2-P04-VOICE-1"), mediaSeries("MED2-JAN-V-1"), mediaSeries("MED2-ZZZ-1")]).toEqual(["P04", "JAN", "OTHER"]);
  });
  it("filters are strict (unknown values ignored, never echoed) and paginate by 50", () => {
    expect(parseMediaFilters({ type: "video", serie: "X", revue: "cleared", droits: "cleared", q: "<b>", page: "-1" })).toEqual({ kind: null, series: null, review: null, rights: null, q: null, page: 1 });
    expect(parseMediaFilters({ type: "audio", serie: "OCT", revue: "none", droits: "problem_reported", q: "bell", page: "2" })).toEqual({ kind: "audio", series: "OCT", review: "none", rights: "problem_reported", q: "BELL", page: 2 });
    const assets = Array.from({ length: 120 }, (_, i) => ({ mediaId: `MED2-OCT-ART-A${i}`, kind: i % 2 ? "audio" : "illustration", series: "OCT", review: null }) as unknown as AdminMediaAsset);
    const p = filterMedia(assets, { kind: "audio", series: null, review: null, rights: null, q: null, page: 9 });
    expect([p.total, p.pages, p.page, p.rows.length]).toEqual([60, 2, 2, 10]);
  });
});

describe("SQL refusal mapping", () => {
  it("maps only TKS01 with a known reason; anything else stays a 500", () => {
    expect(adminRefusal({ code: "TKS01", constraint: "superadmin_step_up_required" })).toEqual([403, "step_up_required"]);
    expect(adminRefusal({ code: "TKS01", constraint: "superadmin_closed" })).toEqual([404, "not_found"]);
    expect(adminRefusal({ code: "TKS01", constraint: "other" })).toBeNull();
    expect(adminRefusal({ code: "23505", constraint: "superadmin_forbidden" })).toBeNull();
    expect(Object.keys(ADMIN_REFUSALS).every((k) => read("src/server/db/migrations/0030_v2_superadmin_console.sql").includes(`'${k}'`))).toBe(true);
  });
});

describe("backup receipts", () => {
  it("parses the rehearsal receipt, steps and verify lines; rejects anything malformed", () => {
    expect(parseReceipt("rehearsal exit=0 failed-steps at=2026-12-08T14:11:57Z steps=44\n")).toEqual({ exit: 0, failedSteps: [], at: "2026-12-08T14:11:57Z", steps: 44 });
    expect(parseReceipt("rehearsal exit=1 failed-steps=verify,restore at=2026-12-08T14:11:57Z steps=44")?.failedSteps).toEqual(["verify", "restore"]);
    expect(parseReceipt("exit=0")).toBeNull();
    expect(parseSteps("backup\t0\t0\tPASS\nverify\t0\t1\tFAIL\n")).toEqual({ total: 2, passed: 1, failed: 1 });
    expect(parseSteps("not a tsv")).toBeNull();
    expect(parseVerify('{"cmd": "verify", "deep": true, "objectsChecked": 8, "ok": true, "problemCount": 0, "problems": [], "snapshots": ["a.json"], "warnings": []}')).toEqual({ ok: true, deep: true, objectsChecked: 8, problemCount: 0, snapshots: 1 });
    expect(parseVerify("{")).toBeNull();
    expect(parseVerify('{"cmd":"backup","ok":true}')).toBeNull();
  });
});

describe("publication readiness", () => {
  it("compares visible days with school days per month and class", () => {
    expect([readinessState(0, 0), readinessState(20, 0), readinessState(20, 5), readinessState(20, 20)]).toEqual(["no_school_day", "empty", "partial", "complete"]);
    const cal = { eligibleByMonth: { "2026-09": 20, "2026-10": 21 } } as unknown as Parameters<typeof readiness>[0];
    const r = readiness(cal, [{ gradeCode: "PS", month: "2026-09", editions: 22, visible: 20, visibleDays: 20, published: 22, withdrawn: 0, superseded: 2, corrections: 1 }]);
    expect(r.map((m) => [m.month, m.grades.PS!.state, m.grades.GS!.state])).toEqual([
      ["2026-09", "complete", "empty"],
      ["2026-10", "empty", "empty"],
    ]);
  });
});

describe("07-C fresh review: history cursor instants PostgreSQL would refuse never reach the cast (was a 500)", () => {
  it("accepts real instants, refuses impossible dates and offsets beyond ±15:59", async () => {
    const { validHistoryAt } = await import("@/server/admin/service");
    expect(validHistoryAt("2026-12-08 10:00:00.123456+00")).toBe(true);
    expect(validHistoryAt("2026-12-08 10:00:00-05:30")).toBe(true);
    expect(validHistoryAt("2026-02-30 10:00:00+00")).toBe(false);
    expect(validHistoryAt("2026-12-08 24:00:00+00")).toBe(false);
    expect(validHistoryAt("2026-12-08 10:00:00+20")).toBe(false);
    expect(validHistoryAt("2026-12-08 10:00:00+01:60")).toBe(false);
    expect(validHistoryAt("2026-12-08 10:00:61+00")).toBe(false);
  });
});

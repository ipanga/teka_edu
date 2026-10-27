import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { createAuth } from "@/server/auth/auth";
import { childAccess, decideChildAction, decideChildCreate, type ChildAction, type ChildFacts } from "@/server/authz/policy";
import { COOKIE_PREFIX, DISPLAY_HOUSEHOLD_COOKIE, SESSION_COOKIE } from "@/server/config/cookies";
import type { Db } from "@/server/db/client";
import { assertContextIdentity, ContextError } from "@/server/db/context";
import { validate } from "@/server/http/request";
import {
  ACADEMIC_YEARS,
  changeEnrollmentBody,
  childNameIssue,
  createChildBody,
  dayWithinYear,
  displayHouseholdBody,
  isCalendarDay,
  normalizeChildName,
  updateChildBody,
  versionOnlyBody,
} from "@/shared/contracts/children";

const ROOT = path.resolve(import.meta.dirname, "../..");

describe("academic year", () => {
  it("is exactly the accepted calendar's bounds (docs/pedagogy/calendar_2026_2027.csv)", () => {
    const lines = readFileSync(path.join(ROOT, "docs/pedagogy/calendar_2026_2027.csv"), "utf8").trim().split(/\r?\n/).slice(1);
    const dates = lines.map((l) => l.split(",")[0]!).sort();
    expect(dates).toHaveLength(305);
    expect(ACADEMIC_YEARS).toEqual([{ id: "2026-2027", start: dates[0], end: dates[dates.length - 1] }]);
    expect(ACADEMIC_YEARS[0]).toEqual({ id: "2026-2027", start: "2026-09-01", end: "2027-07-02" });
  });

  it("bounds are inclusive; calendar days are real days", () => {
    const y = ACADEMIC_YEARS[0];
    expect([dayWithinYear("2026-09-01", y), dayWithinYear("2027-07-02", y), dayWithinYear("2026-08-31", y), dayWithinYear("2027-07-03", y)]).toEqual([true, true, false, false]);
    expect([isCalendarDay("2027-02-28"), isCalendarDay("2027-02-29"), isCalendarDay("2026-13-01"), isCalendarDay("2026-9-1"), isCalendarDay("x")]).toEqual([true, false, false, false, false]);
  });
});

describe("preferred name (minimal private name)", () => {
  it.each([
    ["Mila", null],
    ["Noé", null],
    ["Marie-Ève", null],
    ["Léa 2", null], // one digit is fine (a nickname), a sequence is not
    ["N'Dji", null],
    ["", "required"],
    ["a".repeat(40), null],
    ["a".repeat(41), "too_long"],
    ["Mila 2026", "invalid_name"],
    ["12", "invalid_name"],
    ["Mila 07", "invalid_name"],
    ["mila@exemple.test", "invalid_name"],
    ["--", "invalid_name"],
    [`Mi${String.fromCodePoint(0x202e)}la`, "invalid_name"],
    [`Mi${String.fromCodePoint(0x07)}la`, "invalid_name"],
  ])("%j -> %s", (name, issue) => {
    expect(childNameIssue(normalizeChildName(name))).toBe(issue);
  });

  it("normalises NFC, trims and collapses whitespace; counts code points", () => {
    expect(normalizeChildName("  Noé   Lou ")).toBe("Noé Lou");
    expect(childNameIssue("é".repeat(40))).toBeNull();
  });
});

describe("child request contracts (strict)", () => {
  const ok = { preferredName: "Mila", level: "PS", academicYear: "2026-2027", startDate: "2026-10-19" };
  it("accepts a valid creation, defaults the start date to null", () => {
    expect(createChildBody.parse(ok)).toEqual(ok);
    expect(createChildBody.parse({ preferredName: " Mila ", level: "GS", academicYear: "2026-2027" })).toEqual({ preferredName: "Mila", level: "GS", academicYear: "2026-2027", startDate: null });
  });

  it.each(["id", "householdId", "ownerId", "userId", "birthdate", "surname", "photo", "school"])("refuses the client field %s", (field) => {
    const r = createChildBody.safeParse({ ...ok, [field]: "x" });
    expect(r.success).toBe(false);
  });

  it("promotes the dedicated codes (422 invalid_name / date_outside_year) and keeps validation_failed otherwise", async () => {
    const name = validate(createChildBody, { ...ok, preferredName: "Mila 2026" }, undefined, ["invalid_name", "date_outside_year"]);
    const date = validate(createChildBody, { ...ok, startDate: "2027-07-03" }, undefined, ["invalid_name", "date_outside_year"]);
    const both = validate(createChildBody, { ...ok, preferredName: "Mila 2026", level: "MS" }, undefined, ["invalid_name", "date_outside_year"]);
    const unknown = validate(createChildBody, { ...ok, householdId: "x" }, undefined, ["invalid_name"]);
    const codes = await Promise.all([name, date, both, unknown].map(async (v) => (v.ok ? null : ((await v.response.json()) as { code: string }).code)));
    expect(codes).toEqual(["invalid_name", "date_outside_year", "validation_failed", "unknown_field"]);
  });

  it("update: permitted fields only, at least one change, a version", () => {
    expect(updateChildBody.safeParse({ preferredName: "Mila", expectedVersion: 1 }).success).toBe(true);
    expect(updateChildBody.safeParse({ englishSupportStep: null, expectedVersion: 3 }).success).toBe(true);
    expect(updateChildBody.safeParse({ expectedVersion: 1 }).success).toBe(false);
    expect(updateChildBody.safeParse({ preferredName: "Mila" }).success).toBe(false);
    expect(updateChildBody.safeParse({ level: "GS", expectedVersion: 1 }).success).toBe(false);
    expect(updateChildBody.safeParse({ englishSupportStep: "S5", expectedVersion: 1 }).success).toBe(false);
    expect(updateChildBody.safeParse({ preferredName: "Mila", expectedVersion: 0 }).success).toBe(false);
  });

  it("enrollment change, version-only and display bodies are strict", () => {
    expect(changeEnrollmentBody.safeParse({ level: "GS", academicYear: "2026-2027", expectedVersion: 2 }).success).toBe(true);
    expect(changeEnrollmentBody.safeParse({ level: "GS", academicYear: "2026-2027", expectedVersion: 2, childId: "x" }).success).toBe(false);
    expect(versionOnlyBody.safeParse({ expectedVersion: 1, archivedAt: null }).success).toBe(false);
    expect(displayHouseholdBody.safeParse({ householdId: "11111111-1111-4111-8111-111111111111" }).success).toBe(true);
    expect(displayHouseholdBody.safeParse({ householdId: "11111111-1111-4111-8111-111111111111", role: "owner" }).success).toBe(false);
  });
});

/**
 * Cases re-stated from the accepted reference rules (prototypes/phase2b/shared/model.js,
 * HOUSEHOLD_ACTIONS + M.can): owner-only management, caregiver read/record by grant,
 * no grant = not visible (404), path mismatch 404, archived read-only (409).
 */
describe("child decisions (ported reference cases)", () => {
  const H = "11111111-1111-4111-8111-111111111111";
  const facts = (over: Partial<ChildFacts>): ChildFacts => ({ child: { householdId: H, archived: false }, membership: { role: "owner" }, grant: null, ...over });
  const owner = facts({});
  const careRead = facts({ membership: { role: "caregiver" }, grant: { permission: "read" } });
  const careRecord = facts({ membership: { role: "caregiver" }, grant: { permission: "record" } });
  const careNone = facts({ membership: { role: "caregiver" }, grant: null });
  const stranger = facts({ membership: null });
  const unknown = facts({ child: null, membership: null });
  const archived = facts({ child: { householdId: H, archived: true } });

  const table: [string, ChildFacts, ChildAction, number | "allow", string?][] = [
    ["owner reads", owner, "child:read", "allow"],
    ["owner updates", owner, "child:update", "allow"],
    ["owner changes enrollment", owner, "child:enrollment_change", "allow"],
    ["owner archives", owner, "child:archive", "allow"],
    ["owner records", owner, "child:record", "allow"],
    ["owner restores a non-archived child", owner, "child:restore", 409, "child_not_archived"],
    ["read caregiver reads", careRead, "child:read", "allow"],
    ["read caregiver updates", careRead, "child:update", 403, "forbidden"],
    ["read caregiver archives", careRead, "child:archive", 403, "forbidden"],
    ["read caregiver changes enrollment", careRead, "child:enrollment_change", 403, "forbidden"],
    ["read caregiver records", careRead, "child:record", 403, "forbidden"],
    ["record caregiver records", careRecord, "child:record", "allow"],
    ["record caregiver updates", careRecord, "child:update", 403, "forbidden"],
    ["caregiver without grant reads", careNone, "child:read", 404, "not_found"],
    ["caregiver without grant updates", careNone, "child:update", 404, "not_found"],
    ["non-member reads", stranger, "child:read", 404, "not_found"],
    ["non-member updates", stranger, "child:update", 404, "not_found"],
    ["unknown child", unknown, "child:read", 404, "not_found"],
    ["path household mismatch", { ...owner, pathHouseholdId: "22222222-2222-4222-8222-222222222222" }, "child:read", 404, "not_found"],
    ["path household match", { ...owner, pathHouseholdId: H }, "child:read", "allow"],
    ["owner reads an archived child", archived, "child:read", "allow"],
    ["owner updates an archived child", archived, "child:update", 409, "child_archived"],
    ["owner changes the enrollment of an archived child", archived, "child:enrollment_change", 409, "child_archived"],
    ["owner restores an archived child", archived, "child:restore", "allow"],
    ["record caregiver records on an archived child", { ...careRecord, child: { householdId: H, archived: true } }, "child:record", 409, "child_archived"],
    ["read caregiver reads an archived child", { ...careRead, child: { householdId: H, archived: true } }, "child:read", "allow"],
  ];
  it.each(table)("%s", (_label, f, action, status, code) => {
    const d = decideChildAction(action, f);
    if (status === "allow") expect(d).toEqual({ allow: true });
    else expect(d).toEqual({ allow: false, status, code });
  });

  it("creation: owner only; caregiver 403; non-member 404", () => {
    expect(decideChildCreate({ role: "owner" })).toEqual({ allow: true });
    expect(decideChildCreate({ role: "caregiver" })).toMatchObject({ allow: false, status: 403, code: "forbidden" });
    expect(decideChildCreate(null)).toMatchObject({ allow: false, status: 404, code: "not_found" });
  });

  it("access level shown to the UI follows the same decision", () => {
    expect([childAccess(owner), childAccess(careRead), childAccess(careRecord), childAccess(careNone), childAccess(stranger)]).toEqual(["owner", "read", "record", null, null]);
  });
});

describe("request context identity and cookie namespace", () => {
  it("the context setter accepts only two lower-case uuids", () => {
    const u = "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee";
    expect(() => assertContextIdentity({ sessionId: u, userId: u })).not.toThrow();
    for (const bad of [{ sessionId: "x", userId: u }, { sessionId: u, userId: u.toUpperCase() }, { sessionId: `${u}'`, userId: u }, { sessionId: "", userId: "" }]) {
      expect(() => assertContextIdentity(bad)).toThrow(ContextError);
    }
  });

  it("every cookie of this Phase 3C build uses the teka3c prefix (the accepted 3A stack uses teka, the accepted 3B stack teka3b)", () => {
    expect(COOKIE_PREFIX).toBe("teka3c");
    expect(SESSION_COOKIE).toBe("teka3c.session_token");
    expect(DISPLAY_HOUSEHOLD_COOKIE).toBe("teka3c.display_household");
    const auth = createAuth({
      db: {} as Db,
      mailer: {
        sendVerification: () => Promise.resolve(),
        sendPasswordReset: () => Promise.resolve(),
        sendPasswordChanged: () => Promise.resolve(),
        sendInvitation: () => Promise.resolve(),
        sendSecurityNotice: () => Promise.resolve(),
      },
      appOrigin: "http://localhost:3001",
      secret: "x".repeat(48),
      secureCookies: false,
      scope: null,
    });
    expect(auth.options.advanced?.cookiePrefix).toBe("teka3c");
    expect(auth.options.advanced?.defaultCookieAttributes).toEqual({ httpOnly: true, sameSite: "lax", path: "/" });
  });

  it("household-zone services never take the connection pool (only the request-context transaction)", () => {
    // Phase 3B.2: the invitation and member services follow the same rule.
    for (const file of ["src/server/services/children.ts", "src/server/services/households.ts", "src/server/services/invitations.ts", "src/server/services/members.ts"]) {
      const src = readFileSync(path.join(ROOT, file), "utf8");
      expect([file, /from "\.\.\/db\/client"/.test(src)]).toEqual([file, false]);
      expect([file, /\(\s*db: Db\b|tx: Db\b|: Db[,)]/.test(src)]).toEqual([file, false]);
      expect([file, /ContextTx/.test(src)]).toEqual([file, true]);
    }
  });
});

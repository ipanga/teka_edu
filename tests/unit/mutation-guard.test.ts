/**
 * Correction B1-MUTATION-REVOCATION-01 (helpers) and the family display invariant.
 * The real behaviour (row-level security refusing a write after a revocation committed
 * while the request waits for a lock) is proven on PostgreSQL in
 * tests/integration/mutation-revocation.test.ts and over HTTP in tests/e2e/children.spec.ts;
 * these unit tests pin the pure rules those paths rely on.
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";
import type { ContextTx } from "@/server/db/context";
import { refusalResponse } from "@/server/http/results";
import { pickBaseHousehold, pickDisplayedHousehold } from "@/server/pages/display";
import { normalizeHint } from "@/server/pages/family";
import { familyHref, returnSuite } from "@/shared/links";
import { expectWritten, guardedWrite, MutationAborted, writtenRows, type Refusal } from "@/server/services/mutation";
import type { HouseholdView } from "@/shared/contracts/households";

const ROOT = path.resolve(import.meta.dirname, "../..");
const UNAUTH: Refusal = { kind: "denied", status: 401, code: "unauthenticated" };

/** A transaction stand-in whose savepoint runs `fn` once (no SQL, no RLS: pure control flow). */
const fakeTx = () => ({ transaction: <T>(fn: (sp: unknown) => Promise<T>) => fn({}) }) as unknown as ContextTx;
const resolve = <T>(v: T) => () => Promise.resolve(v);
const pgError = (code: string) => Object.assign(new Error(`sqlstate ${code}`), { code });

describe("expectWritten", () => {
  it("accepts exactly the expected number of rows without diagnosing", async () => {
    const diagnose = vi.fn(resolve(UNAUTH));
    await expect(expectWritten(1, 1, diagnose)).resolves.toBeUndefined();
    expect(diagnose).not.toHaveBeenCalled();
  });
  it("throws the diagnosed refusal as MutationAborted when 0 rows were written", async () => {
    const err = await expectWritten(0, 1, resolve(UNAUTH)).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(MutationAborted);
    expect((err as MutationAborted).refusal).toEqual(UNAUTH);
  });
  it("throws a plain error (500, not an authorisation answer) when no cause is found", async () => {
    const err = await expectWritten(0, 1, resolve(null)).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(Error);
    expect(err).not.toBeInstanceOf(MutationAborted);
  });
});

describe("guardedWrite", () => {
  it("maps a row-level-security refusal (42501, also wrapped as a cause) to the diagnosed refusal", async () => {
    for (const thrown of [pgError("42501"), Object.assign(new Error("query failed"), { cause: pgError("42501") })]) {
      const err = await guardedWrite(fakeTx(), () => Promise.reject(thrown), resolve(UNAUTH)).catch((e: unknown) => e);
      expect(err).toBeInstanceOf(MutationAborted);
    }
  });
  it("rethrows any other SQL error untouched, without diagnosing it as an authorisation failure", async () => {
    const diagnose = vi.fn(resolve(UNAUTH));
    const original = pgError("23505");
    const err = await guardedWrite(fakeTx(), () => Promise.reject(original), diagnose).catch((e: unknown) => e);
    expect(err).toBe(original);
    expect(diagnose).not.toHaveBeenCalled();
  });
  it("rethrows the original 42501 when the current facts explain nothing (e.g. a missing grant)", async () => {
    const original = pgError("42501");
    const err = await guardedWrite(fakeTx(), () => Promise.reject(original), resolve(null)).catch((e: unknown) => e);
    expect(err).toBe(original);
  });
  it("returns the write result otherwise", async () => {
    await expect(guardedWrite(fakeTx(), resolve([{ version: 3 }]), resolve(UNAUTH))).resolves.toEqual([{ version: 3 }]);
  });
});

describe("writtenRows", () => {
  it("counts RETURNING arrays, driver results and plain counts", () => {
    expect(writtenRows([])).toBe(0);
    expect(writtenRows([{ id: 1 }])).toBe(1);
    expect(writtenRows({ rowCount: 1 })).toBe(1);
    expect(writtenRows({ rowCount: null })).toBe(0);
    expect(writtenRows(1)).toBe(1);
  });
});

describe("refusalResponse", () => {
  it("answers a thrown refusal exactly like a returned one: a hidden child is the same bare 404", async () => {
    const r = refusalResponse({ kind: "denied", status: 404, code: "not_found" }, "req-1");
    expect(r.status).toBe(404);
    const b = (await r.json()) as Record<string, unknown>;
    expect(b.code).toBe("not_found");
    expect(Object.keys(b)).not.toContain("currentVersion");
    expect((await refusalResponse(UNAUTH, "req-2").json()) as Record<string, unknown>).toMatchObject({ code: "unauthenticated" });
    const c = refusalResponse({ kind: "conflict", code: "version_conflict", currentVersion: 7 }, "req-3");
    expect(c.status).toBe(409);
    expect(((await c.json()) as { currentVersion: number }).currentVersion).toBe(7);
  });
});

describe("source: every protected child/household write goes through the guarded helpers", () => {
  it("no direct tx.insert/tx.update remains in the household-zone services", () => {
    // Phase 3B.2: the invitation and member services follow the same rule (R43).
    for (const file of ["src/server/services/children.ts", "src/server/services/households.ts", "src/server/services/invitations.ts", "src/server/services/members.ts"]) {
      const src = readFileSync(path.join(ROOT, file), "utf8");
      expect(src, file).not.toMatch(/\btx\s*\.\s*(insert|update)\s*\(/);
      expect(src, file).not.toMatch(/await\s+storeRecord\(\s*tx\b/);
    }
  });
  it("Phase 3B.2 writes state their exact row counts and every post-lock read-derived success is confirmed on the live context", () => {
    const inv = readFileSync(path.join(ROOT, "src/server/services/invitations.ts"), "utf8");
    const mem = readFileSync(path.join(ROOT, "src/server/services/members.ts"), "utf8");
    for (const [file, src] of [
      ["invitations.ts", inv],
      ["members.ts", mem],
    ] as const) {
      // Every write is a writeExactly(tx, <expected>, diagnose, ...).
      const writes = [...src.matchAll(/\.(insert|update)\(/g)].length;
      const guarded = [...src.matchAll(/writeExactly\(\s*tx,/g)].length;
      expect([file, writes > 0, guarded >= writes]).toEqual([file, true, true]);
    }
    // The "nothing to change" success of a grant replacement is decided only after the
    // context was confirmed on a statement following the post-lock reads (regression of the
    // false 200 found by tests/integration/invitations.test.ts).
    const replace = mem.slice(mem.indexOf("export async function replaceGrants"), mem.indexOf("export async function removeMember"));
    expect(replace.indexOf("contextUser(tx)")).toBeGreaterThan(replace.indexOf("activeGrants(tx"));
    expect(replace.indexOf("contextUser(tx)")).toBeLessThan(replace.indexOf("toRevoke.length === 0 && toAdd.length === 0"));
  });
});

describe("Phase 3B.2 refusals answer like returned ones", () => {
  it("410 / 403 / 409 invitation codes map onto problem+json with their status", async () => {
    expect((await refusalResponse({ kind: "denied", status: 410, code: "invitation_revoked" }, "r").json()) as Record<string, unknown>).toMatchObject({ status: 410, code: "invitation_revoked" });
    expect(refusalResponse({ kind: "denied", status: 403, code: "invitation_wrong_account" }, "r").status).toBe(403);
    expect(refusalResponse({ kind: "conflict", code: "last_owner" }, "r").status).toBe(409);
    const wrong = (await refusalResponse({ kind: "denied", status: 403, code: "invitation_wrong_account" }, "r").json()) as Record<string, unknown>;
    expect(Object.keys(wrong).sort()).toEqual(["code", "requestId", "status", "title", "type"]);
  });
});

const hh = (id: string, myRole: "owner" | "caregiver" = "owner"): HouseholdView => ({ id, displayName: `Foyer ${id}`, createdAt: "2026-10-01T00:00:00.000Z", myRole, version: 1 });

describe("displayed household (FAMILY-RESOURCE-FALLBACK invariant)", () => {
  const A = hh("a");
  const B = hh("b", "caregiver");
  it("a resource page displays the resource's own household, aligned when it is not the remembered one", () => {
    expect(pickDisplayedHousehold([A, B], A, "b")).toEqual({ kind: "ok", household: B, aligned: true });
    expect(pickDisplayedHousehold([A, B], B, "b")).toEqual({ kind: "ok", household: B, aligned: false });
  });
  it("a resource household absent from the membership snapshot is 'missing', never the remembered household", () => {
    expect(pickDisplayedHousehold([A], A, "b")).toEqual({ kind: "missing" });
    expect(pickDisplayedHousehold([A, B], A, "c")).toEqual({ kind: "missing" });
  });
  it("no resource: the remembered household", () => {
    expect(pickDisplayedHousehold([A, B], B, null)).toEqual({ kind: "ok", household: B, aligned: false });
  });
  it("source: loadFamilyContext re-reads the memberships, then fails closed (404), and has no remembered fallback", () => {
    const src = readFileSync(path.join(ROOT, "src/server/pages/family.ts"), "utf8");
    expect(src).toMatch(/pick\.kind === "missing"\)\s*\{\s*households = await listMyHouseholds\(tx, a\)/);
    expect(src).toMatch(/if \(data\.pick\.kind === "missing"\) notFound\(\);/);
    expect(src).not.toMatch(/\?\?\s*data\.remembered/);
  });
});

describe("display hint of family links (correction R44 DISPLAY-ALIGN-PERSISTENCE)", () => {
  const A = hh("a");
  const B = hh("b", "caregiver");
  const C = hh("c");
  it("a link's hint naming one of MY households is displayed, whatever the cookie says", () => {
    expect(pickBaseHousehold([A, B], "b", "a")).toEqual({ kind: "ok", household: B });
    expect(pickBaseHousehold([A, B], "a", "b")).toEqual({ kind: "ok", household: A });
  });
  it("a hint naming no current household (removed, foreign, malformed) is 'missing' - never another household instead", () => {
    expect(pickBaseHousehold([A], "b", "a")).toEqual({ kind: "missing" });
    expect(pickBaseHousehold([A, B], "invalid", null)).toEqual({ kind: "missing" });
  });
  it("no hint: the validated cookie, else the owned household, else the first; no household: none", () => {
    expect(pickBaseHousehold([B, C], null, "c")).toEqual({ kind: "ok", household: C });
    expect(pickBaseHousehold([B, C], null, "forged")).toEqual({ kind: "ok", household: C });
    expect(pickBaseHousehold([B], null, null)).toEqual({ kind: "ok", household: B });
    expect(pickBaseHousehold([], "a", "a")).toEqual({ kind: "none" });
  });
  it("the page's own query and the proxy normalise the hint the same way", () => {
    expect(normalizeHint(undefined)).toBeNull();
    expect(normalizeHint("11111111-1111-4111-8111-11111111111A")).toBe("11111111-1111-4111-8111-11111111111a");
    expect(normalizeHint("x")).toBe("invalid");
    expect(normalizeHint(["11111111-1111-4111-8111-111111111111", "x"])).toBe("invalid");
  });
  it("family links carry the displayed household; the return target after sign-in comes from a fixed allowlist", () => {
    expect(familyHref("/app", "h1")).toBe("/app?foyer=h1");
    expect(familyHref("/app?x=1", "h1")).toBe("/app?x=1&foyer=h1");
    expect(familyHref("/app", null)).toBe("/app");
    expect(returnSuite("invitation")).toBe("invitation");
    for (const v of ["https://evil.test", "//evil.test", "/app", "invitation/../x", ["invitation"], undefined]) expect(returnSuite(v)).toBeNull();
  });
  it("source: no best-effort display write remains; the cookie is written only by the acknowledged switcher route; pages never write cookies", () => {
    const fam = readFileSync(path.join(ROOT, "src/server/pages/family.ts"), "utf8");
    expect(fam).not.toMatch(/\.set\(|Set-Cookie/);
    expect(() => readFileSync(path.join(ROOT, "src/components/shell/DisplayAlign.tsx"))).toThrow();
    const switcher = readFileSync(path.join(ROOT, "src/components/shell/HouseholdSwitcher.tsx"), "utf8");
    // Navigates only after an acknowledged answer for the LATEST choice of a switcher that
    // is still on its page (one instance per location: a soft navigation remounts it).
    expect(switcher).toMatch(/if \(!alive\.current \|\| seq !== latest\.current\) return;/);
    expect(switcher).toMatch(/key=\{`\$\{pathname\}\?\$\{search\.toString\(\)\}`\}/);
    expect(switcher).toMatch(/if \(r\.ok && r\.data\.householdId === id\)/);
    const proxy = readFileSync(path.join(ROOT, "src/proxy.ts"), "utf8");
    expect(proxy).toMatch(/forwarded\.delete\(DISPLAY_HINT_HEADER\)/);
  });
});

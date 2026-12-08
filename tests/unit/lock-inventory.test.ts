/**
 * Static inventory of the Phase 3B.3 lock-order and own-transition rules in the
 * application source (note BETTER_AUTH_2FA_REVIEW.md §5.4.4, §5.4.5, §13). The real-PG
 * race tests prove the behaviour; this pins WHERE the sensitive statements may appear, so
 * a new writer cannot silently bypass the reviewed functions.
 */
import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

function sources(dir: string): string[] {
  const out: string[] = [];
  for (const e of readdirSync(dir)) {
    const p = path.join(dir, e);
    if (statSync(p).isDirectory()) out.push(...sources(p));
    else if (/\.tsx?$/.test(p)) out.push(p);
  }
  return out;
}

const ROOT = path.resolve(import.meta.dirname, "../..");
const files = [...sources(path.join(ROOT, "src")), ...sources(path.join(ROOT, "scripts"))].map((f) => ({
  rel: path.relative(ROOT, f),
  text: readFileSync(f, "utf8").replace(/\s+/g, " "),
}));
const where = (re: RegExp) => files.filter((f) => re.test(f.text)).map((f) => f.rel).sort();

describe("session -> proof lock order (B3-SESSION-CASCADE-LOCK)", () => {
  it("step-up proofs are locked or updated only by account/step-up.ts (and, Phase 07-C, locked by the pilot editorial before its SQL-consumed step-up), after the session row of the same proofs", () => {
    expect(where(/update auth_step_up|from auth_step_up p[^`]*for update/i)).toEqual(["src/server/account/step-up.ts", "src/server/v2/pilot/editorial.ts"]);
    const pilot = files.find((f) => f.rel === "src/server/v2/pilot/editorial.ts")!.text;
    const prelock = pilot.slice(pilot.indexOf("async function lockStepUpProofs"));
    const pSession = prelock.search(/from auth_session s where s\.id = [^`]*for update of s/);
    const pProof = prelock.search(/from auth_step_up p[^`]*for update of p/);
    expect([pSession > -1, pSession < pProof]).toEqual([true, true]);
    expect(/update auth_step_up/i.test(pilot)).toBe(false);
    const text = files.find((f) => f.rel === "src/server/account/step-up.ts")!.text;
    const consume = text.slice(text.indexOf("export async function consumeStepUp"));
    const sessionLock = consume.search(/from auth_session s where s\.id = \$\{input\.sessionId\} and s\.user_id = \$\{input\.userId\} for update of s/);
    const proofLock = consume.search(/from auth_step_up p[^`]*for update of p/);
    const consumption = consume.search(/update auth_step_up set consumed_at/);
    expect(sessionLock).toBeGreaterThan(-1);
    expect([sessionLock < proofLock, proofLock < consumption]).toEqual([true, true]);
  });

  it("no source deletes step-up proofs directly (only the session cascade does)", () => {
    expect(where(/delete from auth_step_up/i)).toEqual([]);
  });

  it("the runtime takes the per-adult lock only through adult-lock.ts (raw SQL on auth_user)", () => {
    expect(where(/from auth_user u where u\.id = \$\{userId\} for no key update/i)).toEqual(["src/server/auth/adult-lock.ts"]);
    const runtime = files.filter((f) => f.rel.startsWith("src/server/") && /from auth_user[^`]*for (no key )?update/i.test(f.text)).map((f) => f.rel);
    expect(runtime).toEqual(["src/server/auth/adult-lock.ts"]);
  });
});

describe("own transitions (B3-OWN-TRANSITION-EPOCH)", () => {
  it("backup_codes is written only by enrolment/replacement completion, one-code consumption and the explicit-bump regeneration", () => {
    expect(where(/backup_codes = \$\{|\(secret, backup_codes,/)).toEqual(["src/server/account/service.ts", "src/server/mfa/service.ts"]);
    const account = files.find((f) => f.rel === "src/server/account/service.ts")!.text;
    const regen = account.slice(account.indexOf("export async function regenerateRecoveryCodes"));
    expect(regen.indexOf("set backup_codes")).toBeGreaterThan(-1);
    expect(regen.indexOf("bumpEpoch(c.t, state.userId)")).toBeGreaterThan(regen.indexOf("set backup_codes"));
  });
});

describe("Phase 4 Stage 4.0 A2 recovery (Root C1/C4/D3/D4 static pins; the PG suite proves behaviour)", () => {
  const text = (rel: string) => files.find((f) => f.rel === rel)!.text;
  const fn = (rel: string, start: string, end: string) => {
    const t = text(rel);
    const i = t.indexOf(start);
    return t.slice(i, t.indexOf(end, i + start.length));
  };

  it("no runtime path generates a legacy bank: the legacy generator is gone from src/ and scripts/", () => {
    expect(where(/newRecoveryCodes|generateRandomString\(10\b/)).toEqual([]);
    // Legacy re-encryption exists only for the remainder of a legacy bank after one consumption.
    expect(where(/encryptRecoveryCodes\(/)).toEqual(["src/server/mfa/service.ts", "src/server/mfa/totp.ts"]);
    const rec = fn("src/server/mfa/service.ts", "export async function mfaRecovery", "async function unreadableBank");
    const legacy = rec.slice(rec.indexOf('} else if (format === "legacy") {'), rec.indexOf("} else { return unreadableBank"));
    expect(rec.split("encryptRecoveryCodes(").length - 1).toBe(1);
    expect(legacy.includes("encryptRecoveryCodes(key, used.remaining)")).toBe(true);
    // Every enrolment, replacement and regeneration writes a NEW A2 bank.
    expect(where(/newA2Bank\(/)).toEqual(["src/server/account/service.ts", "src/server/mfa/recovery-codes.ts", "src/server/mfa/service.ts"]);
  });

  it("the A2 module is pure (no SQL, no logging) and the shared format module imports nothing (browser bundle)", () => {
    const a2 = text("src/server/mfa/recovery-codes.ts");
    expect([/drizzle|sql`|\.execute\(/.test(a2), /console\./.test(a2)]).toEqual([false, false]);
    expect(/\bimport\b/.test(text("src/shared/recovery-code-format.ts"))).toBe(false);
    // The MFA page uses only the shared format module, never server code.
    expect(/from "@\/server\//.test(text("src/components/mfa/MfaFlow.tsx"))).toBe(false);
  });

  it("createChallenge has exactly three callers; `recovery` is produced only by mfaRecovery after the CAS; no client-reachable switch", () => {
    const callers = files
      .filter((f) => f.rel !== "src/server/mfa/challenge.ts")
      .flatMap((f) => Array.from({ length: f.text.split("createChallenge(").length - 1 }, () => f.rel));
    expect(callers.sort()).toEqual(["src/server/auth/auth.ts", "src/server/mfa/service.ts", "src/server/mfa/service.ts"]);
    const rec = fn("src/server/mfa/service.ts", "export async function mfaRecovery", "async function unreadableBank");
    expect(rec.indexOf("createChallenge(")).toBeGreaterThan(rec.indexOf("backup_codes = ${remainingStored}"));
    expect(rec.includes('const next: "recovery" | "replacement" = format !== "a2" && staff ? "replacement" : "recovery";')).toBe(true);
    const start = fn("src/server/mfa/service.ts", "export async function mfaReplacementStart", "export async function mfaEnrollmentStart");
    expect(start.includes('purpose: "replacement"')).toBe(true);
    expect(where(/allowStaffRecovery|staffRecovery\s*:/)).toEqual([]);
    expect(text("src/shared/contracts/mfa.ts").includes("export const mfaCodeBody = z.strictObject({ code: z.string().min(1).max(64) });")).toBe(true);
  });

  it("openChallenge(recovery) needs a STRICTLY valid current A2 bank for a grant holder; A2 never consults an operator authorisation", () => {
    const open = fn("src/server/mfa/service.ts", "async function openChallenge", "async function storedBank");
    const recovery = open.slice(open.indexOf('case "recovery":'), open.indexOf('case "replacement":'));
    expect(recovery.includes("if (grant && !isValidA2Bank(await storedBank(t.tx, state.userId))) return consume();")).toBe(true);
    const rec = fn("src/server/mfa/service.ts", "export async function mfaRecovery", "async function unreadableBank");
    expect(rec.split("validAuthorization(").length - 1).toBe(1);
    expect(rec.includes('if (staff && announced !== "a2") { authorizationId = await validAuthorization(t.tx, state);')).toBe(true);
    // The staff 409 still comes BEFORE any code is read or checked.
    expect(rec.indexOf("replacementNeedsAuthorization(t, c, state, announced)")).toBeLessThan(rec.indexOf("consumeA2Code("));
    expect(rec.indexOf("replacementNeedsAuthorization(t, c, state, announced)")).toBeLessThan(rec.indexOf("lockedOut("));
  });

  it("every operator authorisation is found only through validAuthorization, which checks the fixture-only predicate FIRST", () => {
    expect(where(/from auth_mfa_operator_authorization a/)).toEqual(["src/server/mfa/service.ts"]);
    const va = fn("src/server/mfa/service.ts", "async function validAuthorization", "async function openChallenge");
    expect(va.indexOf("if (!(await operatorPathOpen(tx, state.email))) return null;")).toBeGreaterThan(-1);
    expect(va.indexOf("operatorPathOpen(")).toBeLessThan(va.indexOf("for update"));
    const op = text("src/server/mfa/operator-path.ts");
    expect(op.includes('return purposeClass === "fictional_fixture" && typeof email === "string" && FICTIONAL_ADDRESS.test(email);')).toBe(true);
    expect(op.includes("const FICTIONAL_ADDRESS = /^[^\\s@]+@[^\\s@]+\\.test$/;")).toBe(true);
    // No environment variable, header or body decides it.
    expect(/process\.env|headers|body/.test(op.slice(op.indexOf("import { sql }")))).toBe(false);
  });

  it("A2 audit metadata carries counts and labels only (never a code, digest or bank)", () => {
    const rec = fn("src/server/mfa/service.ts", "export async function mfaRecovery", "async function unreadableBank");
    expect(rec.includes('action: "auth.mfa.recovery_code_used", outcome: "success", requestId: c.requestId, metadata: { remaining, staff, format, path } });')).toBe(true);
    const unreadable = fn("src/server/mfa/service.ts", "async function unreadableBank", "async function replacementNeedsAuthorization");
    expect(unreadable.includes("metadata: { format, staff: state.staffRoles.length > 0 }")).toBe(true);
    expect(/stored|digest|body\.code|backup_codes/.test(unreadable)).toBe(false);
  });
});

describe("post-wait clock (R2)", () => {
  it("no statement both waits for a row lock and decides a time check: FOR UPDATE statements of the MFA, step-up, actor and adult-lock code carry no statement_timestamp()", () => {
    const scoped = files.filter((f) => /^src\/server\/(mfa|account|actor|auth)\//.test(f.rel));
    const offenders: string[] = [];
    for (const f of scoped) {
      for (const m of f.text.matchAll(/sql`([^`]*)`/g)) {
        const stmt = m[1]!;
        if (/for (no key )?update/i.test(stmt) && /statement_timestamp\(\)/.test(stmt)) offenders.push(f.rel);
      }
    }
    expect(offenders).toEqual([]);
  });

  it("every UPDATE/DELETE whose WHERE reads the clock is one of the reviewed, non-waiting or conservative statements", () => {
    const found: string[] = [];
    for (const f of files.filter((x) => /^src\/server\/(mfa|account|actor|auth)\//.test(x.rel))) {
      for (const m of f.text.matchAll(/sql`([^`]*)`/g)) {
        const stmt = m[1]!.trim();
        const where = stmt.toLowerCase().split(" where ").slice(1).join(" where ");
        if (/^(update|delete)/i.test(stmt) && where.includes("statement_timestamp()")) found.push(`${f.rel}: ${stmt.slice(0, 30)}`);
      }
    }
    expect(found.sort()).toEqual(
      [
        // after the session row and proof locks of the same transaction (fresh statement)
        "src/server/account/step-up.ts: update auth_step_up set consum",
        // after the session row lock of the same transaction (fresh statement)
        "src/server/actor/actor.ts: update auth_session set teka_l",
        // the permit was inserted by this uncommitted transaction: no other can lock it
        "src/server/auth/auth.ts: delete from auth_session_permi",
        "src/server/auth/auth.ts: delete from auth_session_permi",
        // cleanup of dead challenges: an earlier (pre-wait) clock only deletes fewer rows
        "src/server/mfa/challenge.ts: delete from auth_mfa_challenge",
      ].sort(),
    );
  });
});

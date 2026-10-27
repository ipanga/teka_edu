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
  it("step-up proofs are locked or updated only by account/step-up.ts, after the session row of the same proofs", () => {
    expect(where(/update auth_step_up|from auth_step_up p[^`]*for update/i)).toEqual(["src/server/account/step-up.ts"]);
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

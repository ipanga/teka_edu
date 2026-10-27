/**
 * Limited MFA challenges (Phase 3B.3, note §3, §5.4.4). A challenge is a purpose-bound,
 * single-use, epoch-bound, short-lived proof that a correct, still-current password was
 * presented. It is NOT a session and never authorises anything outside /api/v1/mfa/*.
 *
 * Token: 32 bytes from the operating system's CSPRNG, base64url (43 characters) in the
 * teka3b.mfa cookie only; the database stores the SHA-256 of the raw bytes. The token is
 * never logged, audited, put in a URL or returned in a body.
 */
import { createHash, randomBytes } from "node:crypto";
import { sql } from "drizzle-orm";
import { MFA_COOKIE, MFA_COOKIE_PATH } from "../config/cookies";
import type { Tx } from "../db/client";
import type { MfaChallengePurpose } from "../db/schema";

const TOKEN_BYTES = 32;
const TOKEN_FORMAT = /^[A-Za-z0-9_-]{43}$/;

export function newChallengeToken(): { token: string; hash: string } {
  const raw = randomBytes(TOKEN_BYTES);
  return { token: raw.toString("base64url"), hash: createHash("sha256").update(raw).digest("hex") };
}

export function challengeTokenHash(token: string | null | undefined): string | null {
  if (typeof token !== "string" || !TOKEN_FORMAT.test(token)) return null;
  const raw = Buffer.from(token, "base64url");
  if (raw.length !== TOKEN_BYTES || raw.toString("base64url") !== token) return null;
  return createHash("sha256").update(raw).digest("hex");
}

/** The challenge token of a request (the teka3b.mfa cookie only; never a body or header). */
export function challengeTokenFromRequest(req: Request): string | null {
  const header = req.headers.get("cookie") ?? "";
  let found: string | null = null;
  for (const part of header.split(/;\s*/)) {
    const eq = part.indexOf("=");
    if (eq > 0 && part.slice(0, eq) === MFA_COOKIE) {
      // Two cookies of the same name (e.g. a planted one on another path): refuse both.
      if (found !== null) return null;
      found = part.slice(eq + 1);
    }
  }
  return found;
}

function attributes(maxAge: number, secure: boolean): string {
  return `Path=${MFA_COOKIE_PATH}; Max-Age=${maxAge}; HttpOnly; SameSite=Strict${secure ? "; Secure" : ""}`;
}

export function mfaCookie(token: string, expiresAt: Date, now: Date, secure: boolean): string {
  const maxAge = Math.max(1, Math.min(15 * 60, Math.floor((expiresAt.getTime() - now.getTime()) / 1000)));
  return `${MFA_COOKIE}=${token}; ${attributes(maxAge, secure)}`;
}

export function clearedMfaCookie(secure: boolean): string {
  return `${MFA_COOKIE}=; ${attributes(0, secure)}`;
}

/**
 * Creates a challenge bound to the adult's CURRENT security epoch (read by the caller under
 * the per-adult lock), after deleting the adult's dead challenges (consumed, expired or of
 * an older epoch: bounded by user_id, no periodic job). Ensures the account-global MFA
 * state row exists. The database sets created_at / expires_at (statement time).
 */
export async function createChallenge(
  tx: Tx,
  input: { userId: string; purpose: MfaChallengePurpose; securityEpoch: number; operatorAuthorizationId?: string | null },
): Promise<{ id: string; token: string; expiresAt: Date; now: Date }> {
  await tx.execute(sql`insert into auth_mfa_state (user_id) values (${input.userId}) on conflict (user_id) do nothing`);
  await tx.execute(sql`
    delete from auth_mfa_challenge
    where user_id = ${input.userId}
      and (consumed_at is not null or expires_at <= statement_timestamp() or security_epoch <> ${input.securityEpoch})`);
  const { token, hash } = newChallengeToken();
  const r = await tx.execute<{ id: string; expires_at: Date; now: Date }>(sql`
    insert into auth_mfa_challenge (user_id, purpose, token_hash, security_epoch, operator_authorization_id, expires_at)
    values (${input.userId}, ${input.purpose}, ${hash}, ${input.securityEpoch}, ${input.operatorAuthorizationId ?? null}, statement_timestamp() + interval '1 minute')
    returning id, expires_at, statement_timestamp() as now`);
  const row = r.rows[0];
  if (!row) throw new Error("challenge not created");
  return { id: row.id, token, expiresAt: new Date(row.expires_at), now: new Date(row.now) };
}

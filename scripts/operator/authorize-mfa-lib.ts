/**
 * Controlled LOCAL operator authorisation of a lost-factor REPLACEMENT (Phase 3B.3, note
 * §6.1; accepted AUTHENTICATION_SECURITY §5: "identity check by the project owner, a session
 * revoke, and re-enrolment"). This command is the recorded step that follows the project
 * owner's identity verification, which happens OUTSIDE the system and is not automated.
 *
 * - Runs with the migrator connection only, never through a web route; refused in
 *   production; fictional .test addresses only.
 * - Requires --reason, --operator, --execute and --confirm <email>; otherwise a dry run.
 * - One transaction in the canonical order (note §5.4.5): the adult's row (per-adult lock,
 *   FOR NO KEY UPDATE) -> security_epoch + 1 (RETURNING) -> ONE authorisation bound to that
 *   NEW epoch, valid at most 24 h -> every challenge, permit and session of the adult
 *   revoked -> audit. After COMMIT: a notification e-mail (local inbox only).
 * - Phase 3D.1: with `outbox` (the CLI), the token-free notice is STAGED in that same
 *   transaction (mail_outbox, migration 0016) and dispatched after COMMIT, so a crash after
 *   COMMIT leaves a durable job; `notify` (the older after-commit callback) is used only
 *   without an outbox.
 * - The authorisation is valid only while the adult's epoch still equals its own: any later
 *   reset, status change, grant change, factor change or second authorisation ends it.
 * - It never touches grants, status, the password or the factor: the adult re-enrols
 *   through the normal sign-in (password + recovery code, or password + "lost factor"),
 *   and the factor is replaced atomically, keeping qualification.
 * - Phase 4 Stage 4.0 (native01, CLI privacy only; the library behaviour above is
 *   unchanged): the CLI takes the address ONLY from the masked terminal prompt and prints a
 *   failure ONLY through safe-output.ts with the static allow-list below (see the end of
 *   this file); never an error's message, cause, detail, stack, query or parameters.
 */
import { parseArgs } from "node:util";
import { sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/node-postgres";
import pg from "pg";
import { assertLocalDatabaseUrl, describeDatabaseUrl, LocalGuardError } from "../../src/server/config/local-guards";
import * as schema from "../../src/server/db/schema";
import type { NoticeOutbox, StagedNotice } from "../../src/server/mail/outbox";
import { COMMON_MESSAGES, type FailureMessages } from "./safe-output";
import { InputCancelled, type Question } from "./tty";

export const MAX_AUTHORIZATION_HOURS = 24;

export type AuthorizeInput = {
  migratorUrl: string;
  email: string;
  reason: string;
  operator: string;
  execute: boolean;
  confirm?: string;
  hours?: number;
  /** After-commit notification without an outbox (older tests pass a recorder). */
  notify?: (email: string) => Promise<void>;
  /** Phase 3D.1: stage the notice in the authorisation transaction, dispatch after COMMIT. */
  outbox?: NoticeOutbox;
};

export type AuthorizeOutcome =
  | { status: "dry_run"; userId: string; wouldInvalidateSessions: number }
  | { status: "authorized"; userId: string; authorizationId: string; expiresAt: string; securityEpoch: number; sessionsRevoked: number; notified: boolean };

export class AuthorizeRefused extends Error {
  constructor(readonly code: string, message: string) {
    super(message);
    this.name = "AuthorizeRefused";
  }
}

export async function authorizeMfaReplacement(input: AuthorizeInput): Promise<AuthorizeOutcome> {
  assertLocalDatabaseUrl(input.migratorUrl, "DATABASE_MIGRATOR_URL");
  if (describeDatabaseUrl(input.migratorUrl).user !== "teka_migrator") throw new LocalGuardError("The operator command runs as the local teka_migrator role only");
  if (process.env.NODE_ENV === "production") throw new LocalGuardError("The operator command is local-only in Phase 3B");
  const email = input.email.trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.test$/.test(email)) throw new AuthorizeRefused("not_fictional", "Only fictional .test addresses are accepted in Phase 3B");
  const reason = input.reason.trim();
  const operator = input.operator.trim();
  if (reason.length < 1 || reason.length > 300) throw new AuthorizeRefused("reason_required", "A reason of 1 to 300 characters is required");
  if (operator.length < 1 || operator.length > 120) throw new AuthorizeRefused("operator_required", "An operator label of 1 to 120 characters is required");
  const hours = input.hours ?? MAX_AUTHORIZATION_HOURS;
  if (!Number.isInteger(hours) || hours < 1 || hours > MAX_AUTHORIZATION_HOURS) throw new AuthorizeRefused("invalid_duration", "--hours must be an integer from 1 to 24");
  if (input.execute && (input.confirm ?? "").trim().toLowerCase() !== email) {
    throw new AuthorizeRefused("confirmation_mismatch", "--confirm must repeat the target e-mail address exactly");
  }

  const client = new pg.Client({ connectionString: input.migratorUrl, application_name: "teka-operator" });
  await client.connect();
  let outcome: AuthorizeOutcome;
  const notice: { staged: StagedNotice | null } = { staged: null };
  try {
    const db = drizzle(client, { schema });
    outcome = await db.transaction(async (tx) => {
      const u = await tx.execute<{ id: string; status: string; email_verified: boolean }>(sql`
        select id, status, email_verified from auth_user where email = ${email} for no key update`);
      const user = u.rows[0];
      if (!user) throw new AuthorizeRefused("adult_not_found", "No existing adult account has this address");
      if (user.status !== "active") throw new AuthorizeRefused("adult_not_active", "The adult account is not active");
      if (!user.email_verified) throw new AuthorizeRefused("adult_not_verified", "The adult's e-mail address is not verified");
      const f = await tx.execute<{ n: number }>(sql`select count(*)::int as n from auth_two_factor where user_id = ${user.id} and verified`);
      if ((f.rows[0]?.n ?? 0) !== 1) throw new AuthorizeRefused("no_factor", "The adult has no verified factor to replace (enrolment needs no authorisation)");
      const live = await tx.execute<{ n: number }>(sql`select count(*)::int as n from auth_session where user_id = ${user.id}`);
      if (!input.execute) return { status: "dry_run", userId: user.id, wouldInvalidateSessions: live.rows[0]?.n ?? 0 } as const;
      const st = await tx.execute<{ e: string }>(sql`
        update auth_security_state set security_epoch = security_epoch + 1 where user_id = ${user.id} returning security_epoch::text as e`);
      const epoch = Number(st.rows[0]?.e);
      if (!Number.isFinite(epoch) || epoch < 1) throw new Error("security state missing");
      const a = await tx.execute<{ id: string; expires_at: Date }>(sql`
        insert into auth_mfa_operator_authorization (user_id, kind, security_epoch, operator_label, reason, expires_at)
        values (${user.id}, 'factor_replacement', ${epoch}, ${operator}, ${reason}, statement_timestamp() + make_interval(hours => ${hours}))
        returning id, expires_at`);
      const auth = a.rows[0];
      if (!auth) throw new Error("authorisation not created");
      await tx.execute(sql`delete from auth_mfa_challenge where user_id = ${user.id}`);
      await tx.execute(sql`delete from auth_session_permit where user_id = ${user.id}`);
      const revoked = await tx.execute(sql`delete from auth_session where user_id = ${user.id} returning id`);
      await tx.insert(schema.auditEvent).values({
        actorType: "operator",
        actorLabel: operator,
        action: "staff.mfa.replacement_authorized",
        outcome: "success",
        targetType: "adult",
        targetId: user.id,
        reason,
        metadata: { hours, sessionsRevoked: revoked.rows.length },
      });
      if (input.outbox) notice.staged = await input.outbox.stage(tx, { userId: user.id, email, kind: "security_notice", notice: "mfa_replacement_authorized" });
      return {
        status: "authorized",
        userId: user.id,
        authorizationId: auth.id,
        expiresAt: new Date(auth.expires_at).toISOString(),
        securityEpoch: epoch,
        sessionsRevoked: revoked.rows.length,
        notified: false,
      } as const;
    });
  } finally {
    await client.end();
  }
  if (outcome.status === "authorized" && input.outbox && notice.staged) {
    const sent = await input.outbox.dispatch(notice.staged).catch(() => "not_claimed" as const);
    return { ...outcome, notified: sent === "accepted" };
  }
  if (outcome.status === "authorized" && input.notify) {
    try {
      await input.notify(email);
      outcome = { ...outcome, notified: true };
    } catch {
      outcome = { ...outcome, notified: false };
    }
  }
  return outcome;
}

/* ------------------------------------------------------------------------------------------
 * CLI support (native01): pure, no database. Used by authorize-mfa-replacement.ts only.
 * ---------------------------------------------------------------------------------------- */

/**
 * The STATIC text of every refusal the CLI prints (safe-output.ts). Each code thrown by this
 * library or its CLI has an entry (unit-pinned); nothing of an error's own text is printed.
 */
export const AUTHORIZE_MFA_MESSAGES: FailureMessages = {
  ...COMMON_MESSAGES,
  missing_arguments: "--reason and --operator are required.",
  address_argument_refused:
    "The account address is never accepted as an argument (--email and --confirm were removed): an argument can stay in the shell history and the process list. Nothing was sent to the database. Re-run without it and type the address at the masked prompt.",
  metadata_contains_address: "--reason and --operator must not contain an e-mail address (both are stored in the audit record). Nothing was sent to the database.",
  not_fictional: "Only fictional .test addresses are accepted by this command.",
  reason_required: "A reason of 1 to 300 characters is required.",
  operator_required: "An operator label of 1 to 120 characters is required.",
  invalid_duration: "--hours must be an integer from 1 to 24.",
  confirmation_mismatch: "The re-typed address does not match the first one.",
  adult_not_found: "No existing adult account has this address.",
  adult_not_active: "The adult account is not active.",
  adult_not_verified: "The adult's e-mail address is not verified.",
  no_factor: "The adult has no verified factor to replace (enrolment needs no authorisation).",
};

/** The allow-listed code of a known refusal (null: an unexpected error, printed without details). */
export function authorizeRefusalCode(e: unknown): string | null {
  if (e instanceof AuthorizeRefused || e instanceof InputCancelled) return e.code;
  if (e instanceof LocalGuardError) return "local_guard";
  return null;
}

/** The address flags of the former CLI: refused before parsing, whatever their form. */
export const LEGACY_ADDRESS_FLAGS = ["--email", "--confirm"] as const;

/** Any e-mail-like token (the metadata is persisted, so an address never belongs there). */
const ADDRESS_LIKE = /[^\s@]+@[^\s@]+/;

export type AuthorizeCliArgs = { reason: string; operator: string; hours?: string; execute: boolean };

/**
 * Strict CLI arguments. A legacy address flag (`--email x`, `--email=x`, `--confirm …`) is
 * refused FIRST with its own code, so its value is never parsed or echoed; any other unknown
 * flag or a positional is Node's parse error (printed as invalid_arguments, never echoed).
 */
export function parseAuthorizeArgs(args: readonly string[]): AuthorizeCliArgs {
  for (const a of args) {
    if (LEGACY_ADDRESS_FLAGS.some((f) => a === f || a.startsWith(`${f}=`))) {
      throw new AuthorizeRefused("address_argument_refused", "address arguments are not accepted");
    }
  }
  const { values } = parseArgs({
    args: [...args],
    options: {
      reason: { type: "string" },
      operator: { type: "string" },
      hours: { type: "string" },
      execute: { type: "boolean", default: false },
    },
    strict: true,
    allowPositionals: false,
  });
  if (!values.reason || !values.operator) throw new AuthorizeRefused("missing_arguments", "--reason and --operator are required");
  if (ADDRESS_LIKE.test(values.reason) || ADDRESS_LIKE.test(values.operator)) {
    throw new AuthorizeRefused("metadata_contains_address", "the metadata contains an address");
  }
  return { reason: values.reason, operator: values.operator, hours: values.hours, execute: values.execute ?? false };
}

/** The masked terminal questions: the address, and for --execute its masked re-typing. */
export function authorizeAddressQuestions(execute: boolean): Question[] {
  return [
    { text: "Adresse du compte fictif (.test) concerné (la saisie reste masquée) : ", hidden: true },
    ...(execute ? [{ text: "Retapez la même adresse (saisie masquée) : ", hidden: true }] : []),
  ];
}

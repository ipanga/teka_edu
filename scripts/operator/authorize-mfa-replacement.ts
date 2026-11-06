/**
 * npm run operator:authorize-mfa-replacement -- \
 *   --reason "<identity verified by the project owner: how>" --operator "<who>" [--hours 24] [--execute]
 *
 * Local-only, fictional .test accounts only (see authorize-mfa-lib.ts; its behaviour is unchanged).
 * Dry run unless --execute is given. Prints ids, counts and times only (never the address, a
 * secret, code or token).
 *
 * Phase 4 Stage 4.0 (native01) privacy corrections:
 * - Interactive and TTY-ONLY. The account address is typed in the terminal WITHOUT being echoed
 *   (never an argument, an environment variable or a pipe, so never in the shell history or the
 *   process list), and re-typed (masked) for --execute. The former --email / --confirm flags are
 *   refused before anything else. --reason / --operator must not contain an address (they are
 *   stored in the audit record). Ctrl+C or end of input cancels before any database work.
 * - A failure prints only an allow-listed refusal code with a static message, or
 *   "unexpected_error" (scripts/operator/safe-output.ts): never an error's message, cause,
 *   detail, stack, query, parameters or URL, which can contain the typed address.
 *
 * Phase 3D.1: with the local SMTP settings and BETTER_AUTH_SECRET present, the notification is
 * staged in the authorisation transaction (outbox) and dispatched after COMMIT to the local
 * inbox; without them no notification is sent (as before without SMTP settings).
 */
import { createMailer } from "../../src/server/auth/mailer";
import { createDbHandle } from "../../src/server/db/client";
import { createNoticeOutbox } from "../../src/server/mail/outbox";
import { AUTHORIZE_MFA_MESSAGES, authorizeAddressQuestions, authorizeMfaReplacement, AuthorizeRefused, authorizeRefusalCode, parseAuthorizeArgs } from "./authorize-mfa-lib";
import { safeFailureLine } from "./safe-output";
import { askAll } from "./tty";

async function main(): Promise<void> {
  const args = parseAuthorizeArgs(process.argv.slice(2));
  if (!process.stdin.isTTY || !process.stdout.isTTY) throw new AuthorizeRefused("tty_required", "interactive terminal required");
  const migratorUrl = process.env.DATABASE_MIGRATOR_URL;
  if (!migratorUrl) throw new AuthorizeRefused("migrator_url_required", "DATABASE_MIGRATOR_URL is required");
  const [email = "", confirm] = await askAll(authorizeAddressQuestions(args.execute));
  const smtpHost = process.env.SMTP_HOST;
  const smtpPort = Number(process.env.SMTP_PORT ?? "");
  const secret = process.env.BETTER_AUTH_SECRET;
  const appOrigin = process.env.APP_ORIGIN ?? "http://localhost:3001";
  const mailer = smtpHost && Number.isInteger(smtpPort)
    ? createMailer({ host: smtpHost, port: smtpPort, from: process.env.MAIL_FROM ?? "Teka Edu (local) <ne-pas-repondre@teka-local.test>", appOrigin })
    : null;
  // The dispatch after COMMIT uses its own one-connection pool (same local migrator database).
  const handle = mailer && secret && secret.length >= 32 && args.execute ? createDbHandle(migratorUrl, 1) : null;
  try {
    const outcome = await authorizeMfaReplacement({
      migratorUrl,
      email,
      reason: args.reason,
      operator: args.operator,
      execute: args.execute,
      confirm,
      hours: args.hours === undefined ? undefined : Number(args.hours),
      outbox: handle && mailer && secret ? createNoticeOutbox({ db: handle.db, mailer, secret, appOrigin }) : undefined,
    });
    console.info(`[authorize-mfa] ${JSON.stringify(outcome)}`);
    if (outcome.status === "dry_run") console.info("[authorize-mfa] dry run: nothing changed. Re-run with --execute to apply (the address is typed again, masked).");
  } finally {
    await handle?.pool.end();
  }
}

main().catch((e: unknown) => {
  console.error(safeFailureLine("authorize-mfa", e, authorizeRefusalCode, AUTHORIZE_MFA_MESSAGES));
  process.exit(2);
});

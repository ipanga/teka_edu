/**
 * npm run operator:authorize-mfa-replacement -- --email <adult@exemple.test> \
 *   --reason "<identity verified by the project owner: how>" --operator "<who>" \
 *   [--hours 24] [--execute --confirm <adult@exemple.test>]
 *
 * Local-only (Phase 3B). Dry run unless --execute is given. See authorize-mfa-lib.ts. Prints
 * ids, counts and times only (never a secret, code or token).
 * Phase 3D.1: with the local SMTP settings and BETTER_AUTH_SECRET present, the notification is
 * staged in the authorisation transaction (outbox) and dispatched after COMMIT to the local
 * inbox; without them no notification is sent (as before without SMTP settings).
 */
import { parseArgs } from "node:util";
import { createMailer } from "../../src/server/auth/mailer";
import { createDbHandle } from "../../src/server/db/client";
import { createNoticeOutbox } from "../../src/server/mail/outbox";
import { authorizeMfaReplacement, AuthorizeRefused } from "./authorize-mfa-lib";

async function main(): Promise<void> {
  const { values } = parseArgs({
    options: {
      email: { type: "string" },
      reason: { type: "string" },
      operator: { type: "string" },
      hours: { type: "string" },
      execute: { type: "boolean", default: false },
      confirm: { type: "string" },
    },
    strict: true,
  });
  const migratorUrl = process.env.DATABASE_MIGRATOR_URL;
  if (!migratorUrl) throw new Error("DATABASE_MIGRATOR_URL is required");
  if (!values.email || !values.reason || !values.operator) {
    throw new AuthorizeRefused("missing_arguments", "--email, --reason and --operator are required");
  }
  const smtpHost = process.env.SMTP_HOST;
  const smtpPort = Number(process.env.SMTP_PORT ?? "");
  const secret = process.env.BETTER_AUTH_SECRET;
  const appOrigin = process.env.APP_ORIGIN ?? "http://localhost:3001";
  const mailer = smtpHost && Number.isInteger(smtpPort)
    ? createMailer({ host: smtpHost, port: smtpPort, from: process.env.MAIL_FROM ?? "Teka Edu (local) <ne-pas-repondre@teka-local.test>", appOrigin })
    : null;
  // The dispatch after COMMIT uses its own one-connection pool (same local migrator database).
  const handle = mailer && secret && secret.length >= 32 && values.execute ? createDbHandle(migratorUrl, 1) : null;
  try {
    const outcome = await authorizeMfaReplacement({
      migratorUrl,
      email: values.email,
      reason: values.reason,
      operator: values.operator,
      execute: values.execute ?? false,
      confirm: values.confirm,
      hours: values.hours === undefined ? undefined : Number(values.hours),
      outbox: handle && mailer && secret ? createNoticeOutbox({ db: handle.db, mailer, secret, appOrigin }) : undefined,
    });
    console.info(`[authorize-mfa] ${JSON.stringify(outcome)}`);
    if (outcome.status === "dry_run") console.info("[authorize-mfa] dry run: nothing changed. Add --execute --confirm <email> to apply.");
  } finally {
    await handle?.pool.end();
  }
}

main().catch((e: unknown) => {
  const code = e instanceof AuthorizeRefused ? e.code : "error";
  console.error(`[authorize-mfa] refused (${code}): ${e instanceof Error ? e.message : "unknown error"}`);
  process.exit(2);
});

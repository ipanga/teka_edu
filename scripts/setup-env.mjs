#!/usr/bin/env node
/**
 * Creates the git-ignored local .env with freshly generated random secrets.
 * Repeat-safe: it REFUSES to overwrite an existing .env (delete it yourself first if you
 * really want new secrets, and then also reset the local database volume).
 * Prints variable names only, never values. Plain Node (no dependencies).
 *
 *   node scripts/setup-env.mjs                      # creates ./.env (accepted Phase 3A stack)
 *   node scripts/setup-env.mjs --check              # reports which variables are present
 *   node scripts/setup-env.mjs --phase3b            # creates ./.env.phase3b (isolated Phase 3B stack)
 *   node scripts/setup-env.mjs --phase3b --check
 *   node scripts/setup-env.mjs --phase3c            # creates ./.env.phase3c (isolated Phase 3C stack)
 *   node scripts/setup-env.mjs --phase3c --check
 *   node scripts/setup-env.mjs --phase3d            # creates ./.env.phase3d (isolated Phase 3D stack)
 *   node scripts/setup-env.mjs --phase3d --check
 *   node scripts/setup-env.mjs --phase3e            # creates ./.env.phase3e (isolated Phase 3E stack)
 *   node scripts/setup-env.mjs --phase3e --check
 *
 * The Phase 3B / 3C / 3D / 3E files are used ONLY with their explicit override command lines
 *   docker compose -p teka-edu-phase3b --env-file .env.phase3b -f compose.yaml -f compose.phase3b.yaml ...
 *   docker compose -p teka-edu-phase3c --env-file .env.phase3c -f compose.yaml -f compose.phase3c.yaml ...
 *   docker compose -p teka-edu-phase3d --env-file .env.phase3d -f compose.yaml -f compose.phase3d.yaml ...
 *   docker compose -p teka-edu-phase3e --env-file .env.phase3e -f compose.yaml -f compose.phase3e.yaml ...
 * and never touch another stack's env file, containers, images or volumes.
 * Arguments are strict (Phase 3C): an unknown, repeated or conflicting flag (e.g. both
 * --phase3b and --phase3c) is refused before any file is read or written.
 * Phase 3D: mail stays on the local Mailpit inbox; no file ever receives a Resend key (the
 * application refuses RESEND_API_KEY outside an authorised production deployment).
 * Phase 3E: the same variables and rules for the isolated 3E stack; no editorial mode variable
 * (the canonical app keeps its editorial feature off in compose.phase3e.yaml).
 */
import { randomBytes } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const KNOWN_FLAGS = new Set(["--phase3b", "--phase3c", "--phase3d", "--phase3e", "--check"]);
const args = process.argv.slice(2);
const refuse = (why) => {
  console.error(`setup-env: ${why} (no change made). Usage: node scripts/setup-env.mjs [--phase3b | --phase3c | --phase3d | --phase3e] [--check]`);
  process.exit(2);
};
for (const a of args) if (!KNOWN_FLAGS.has(a)) refuse(`unknown argument "${a.replace(/[^\x20-\x7e]/g, "?").slice(0, 40)}"`);
if (new Set(args).size !== args.length) refuse("repeated argument");
const phase3b = args.includes("--phase3b");
const phase3c = args.includes("--phase3c");
const phase3d = args.includes("--phase3d");
const phase3e = args.includes("--phase3e");
if ([phase3b, phase3c, phase3d, phase3e].filter(Boolean).length > 1) refuse("--phase3b, --phase3c, --phase3d and --phase3e are mutually exclusive");
const stackFlag = phase3b ? " --phase3b" : phase3c ? " --phase3c" : phase3d ? " --phase3d" : phase3e ? " --phase3e" : "";
const fileName = phase3b ? ".env.phase3b" : phase3c ? ".env.phase3c" : phase3d ? ".env.phase3d" : phase3e ? ".env.phase3e" : ".env";
const target = path.join(root, fileName);
const secret = (bytes) => randomBytes(bytes).toString("base64url");

const REQUIRED = [
  "COMPOSE_PROJECT_NAME",
  "TEKA_ENV",
  "APP_ORIGIN",
  "APP_PORT",
  "DB_PORT",
  "MAILPIT_UI_PORT",
  "MAILPIT_SMTP_PORT",
  "POSTGRES_PASSWORD",
  "TEKA_DB_NAME",
  "TEKA_DB_MIGRATOR_PASSWORD",
  "TEKA_DB_APP_PASSWORD",
  "BETTER_AUTH_SECRET",
  "MAIL_FROM",
];

if (args.includes("--check")) {
  if (!existsSync(target)) {
    console.log(`${fileName}: missing (run: node scripts/setup-env.mjs${stackFlag})`);
    process.exit(1);
  }
  const keys = new Set(
    readFileSync(target, "utf8")
      .split(/\r?\n/)
      .map((l) => l.match(/^([A-Z0-9_]+)=/)?.[1])
      .filter(Boolean),
  );
  const missing = REQUIRED.filter((k) => !keys.has(k));
  console.log(missing.length ? `${fileName}: missing ${missing.join(", ")}` : `${fileName}: all ${REQUIRED.length} variables present`);
  process.exit(missing.length ? 1 : 0);
}

if (existsSync(target)) {
  console.error(`${fileName} already exists: refusing to overwrite it (no change made).`);
  process.exit(1);
}

// Non-secret settings per stack. Phase 3B, 3C, 3D and 3E use their own project, ports and origin
// so the local stacks never share containers, volumes, published ports or cookies.
const stack = phase3b
  ? { label: "Phase 3B", project: "teka-edu-phase3b", origin: "http://localhost:3001", app: 3001, db: 5434, ui: 8026, smtp: 1026 }
  : phase3c
    ? { label: "Phase 3C", project: "teka-edu-phase3c", origin: "http://localhost:3002", app: 3002, db: 5435, ui: 8027, smtp: 1027 }
    : phase3d
      ? { label: "Phase 3D", project: "teka-edu-phase3d", origin: "http://localhost:3004", app: 3004, db: 5436, ui: 8028, smtp: 1028 }
      : phase3e
        ? { label: "Phase 3E", project: "teka-edu-phase3e", origin: "http://localhost:3006", app: 3006, db: 5437, ui: 8029, smtp: 1029 }
        : { label: "Phase 3A", project: "teka-edu-phase3a", origin: "http://localhost:3000", app: 3000, db: 5433, ui: 8025, smtp: 1025 };

const lines = [
  `# Teka Edu - ${stack.label} LOCAL development secrets. Generated by scripts/setup-env.mjs.`,
  "# Git-ignored. Never commit, copy into prompts or logs, or reuse outside this machine.",
  `COMPOSE_PROJECT_NAME=${stack.project}`,
  "TEKA_ENV=local",
  `APP_ORIGIN=${stack.origin}`,
  `APP_PORT=${stack.app}`,
  `DB_PORT=${stack.db}`,
  `MAILPIT_UI_PORT=${stack.ui}`,
  `MAILPIT_SMTP_PORT=${stack.smtp}`,
  `POSTGRES_PASSWORD=${secret(24)}`,
  "TEKA_DB_NAME=teka_dev",
  `TEKA_DB_MIGRATOR_PASSWORD=${secret(24)}`,
  `TEKA_DB_APP_PASSWORD=${secret(24)}`,
  `BETTER_AUTH_SECRET=${secret(48)}`,
  "MAIL_FROM=Teka Edu (local) <ne-pas-repondre@teka-local.test>",
  "",
];
writeFileSync(target, lines.join("\n"), { encoding: "utf8", mode: 0o600, flag: "wx" });
console.log(`${fileName} created with ${REQUIRED.length} variables (values not shown).`);

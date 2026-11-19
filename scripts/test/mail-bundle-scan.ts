/**
 * `npm run test:mail-bundle` (Phase 3D.1, after `npm run build`): the mail provider code and
 * any credential name stay out of the CLIENT bundle. Every file under .next/static is scanned
 * for markers of the Resend SDK, its transitive modules, the server mail modules and the
 * credential variable names; any hit fails. The server output is checked too: no embedded copy
 * of the SDK may be compiled into .next/server.
 *
 * OVH production readiness: the production mailer now imports the SDK (TEKA_ENV=production only).
 * next.config.ts declares it in serverExternalPackages, so the SDK stays OUT of .next/server
 * (unchanged condition: serverFilesWithResendSdk must be 0) and is loaded at runtime from
 * node_modules. The standalone build must therefore TRACE it: .next/standalone must exist and
 * .next/standalone/node_modules/resend/package.json must exist with the pinned version, no file of
 * the standalone application tree (node_modules skipped, symlinks not followed) may embed SDK
 * markers, and every Turbopack external alias .next/standalone/.next/node_modules/resend-<hash>
 * must be a symlink resolving to exactly that traced package.
 * Prints file counts and booleans only.
 */
import { existsSync, lstatSync, readdirSync, readFileSync, realpathSync, statSync } from "node:fs";
import path from "node:path";

const ROOT = path.resolve(import.meta.dirname, "../..");
const MARKERS = [
  "RESEND_API_KEY",
  "RESEND_BASE_URL",
  "RESEND_DEBUG",
  "RESEND_WEBHOOK_SECRET",
  "api.resend.com",
  "resend-node:",
  "Missing API key. Pass it to the constructor",
  "postal-mime",
  "standardwebhooks",
  "teka.mail.frozen-attempt",
  "teka-mail-binding",
  "teka-mail/v1/",
  "mail_outbox",
  "BETTER_AUTH_SECRET",
];
const SDK_MARKERS = ["resend-node:", "Missing API key. Pass it to the constructor"];

function files(dir: string): string[] {
  if (!existsSync(dir)) return [];
  const out: string[] = [];
  for (const e of readdirSync(dir)) {
    const p = path.join(dir, e);
    if (statSync(p).isDirectory()) out.push(...files(p));
    else if (/\.(js|mjs|cjs|json|html|txt|map|css)$/.test(p)) out.push(p);
  }
  return out;
}

const client = files(path.join(ROOT, ".next/static"));
const server = files(path.join(ROOT, ".next/server"));
if (client.length === 0) {
  console.error("[mail-bundle] no client build found (.next/static): run npm run build first");
  process.exit(1);
}
const clientHits: Record<string, number> = {};
for (const f of client) {
  const text = readFileSync(f, "utf8");
  for (const m of MARKERS) if (text.includes(m)) clientHits[m] = (clientHits[m] ?? 0) + 1;
}
let serverSdk = 0;
for (const f of server) {
  const text = readFileSync(f, "utf8");
  if (SDK_MARKERS.some((m) => text.includes(m))) serverSdk += 1;
}

/** Application files of the standalone tree: every node_modules directory is skipped and no symlink is followed. */
function appFiles(dir: string): string[] {
  const out: string[] = [];
  for (const e of readdirSync(dir)) {
    const p = path.join(dir, e);
    const st = lstatSync(p);
    if (st.isSymbolicLink()) continue;
    if (st.isDirectory()) {
      if (e !== "node_modules") out.push(...appFiles(p));
    } else if (/\.(js|mjs|cjs|json|html|txt|map|css)$/.test(p)) out.push(p);
  }
  return out;
}

// The standalone runtime: the SDK resolves from its traced node_modules copy only. Turbopack loads an external package
// through an alias symlink (.next/node_modules/resend-<hash>); every such alias must resolve to EXACTLY that copy.
const standalone = path.join(ROOT, ".next/standalone");
const standalonePresent = existsSync(standalone);
let standaloneResendTraced: boolean | null = null;
let standaloneEmbeddedSdk = 0;
let standaloneResendAliases = 0;
let standaloneResendAliasesOk: boolean | null = null;
if (standalonePresent) {
  const pinned = (JSON.parse(readFileSync(path.join(ROOT, "package.json"), "utf8")) as { dependencies: Record<string, string> }).dependencies.resend;
  const tracedDir = path.join(standalone, "node_modules/resend");
  const tracedManifest = path.join(tracedDir, "package.json");
  standaloneResendTraced = existsSync(tracedManifest) && (JSON.parse(readFileSync(tracedManifest, "utf8")) as { version?: string }).version === pinned;
  for (const f of appFiles(standalone)) {
    const text = readFileSync(f, "utf8");
    if (SDK_MARKERS.some((m) => text.includes(m))) standaloneEmbeddedSdk += 1;
  }
  const aliasDir = path.join(standalone, ".next/node_modules");
  const aliases = existsSync(aliasDir) ? readdirSync(aliasDir).filter((n) => /^resend(-[0-9a-f]+)?$/.test(n)) : [];
  standaloneResendAliases = aliases.length;
  standaloneResendAliasesOk =
    standaloneResendTraced === true &&
    aliases.every((n) => {
      const p = path.join(aliasDir, n);
      return lstatSync(p).isSymbolicLink() && realpathSync(p) === realpathSync(tracedDir);
    });
}

// next.config.ts sets output "standalone": a build without it is incomplete, and the runtime trace is REQUIRED.
const ok =
  Object.keys(clientHits).length === 0 &&
  serverSdk === 0 &&
  standalonePresent &&
  standaloneResendTraced === true &&
  standaloneEmbeddedSdk === 0 &&
  standaloneResendAliasesOk === true;
process.stdout.write(
  `${JSON.stringify(
    {
      gate: "mail-bundle",
      ok,
      clientFiles: client.length,
      serverFiles: server.length,
      clientMarkerHits: clientHits,
      serverFilesWithResendSdk: serverSdk,
      standalonePresent,
      standaloneResendTraced,
      standaloneAppFilesWithResendSdk: standaloneEmbeddedSdk,
      standaloneResendAliases,
      standaloneResendAliasesOk,
    },
    null,
    1,
  )}\n`,
);
process.exit(ok ? 0 : 1);

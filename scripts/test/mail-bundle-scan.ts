/**
 * `npm run test:mail-bundle` (Phase 3D.1, after `npm run build`): the mail provider code and
 * any credential name stay out of the CLIENT bundle. Every file under .next/static is scanned
 * for markers of the Resend SDK, its transitive modules, the server mail modules and the
 * credential variable names; any hit fails. The server output is also reported: in Phase 3D
 * no runtime module imports the SDK (resend-client.ts is reached only by tests), so the SDK is
 * expected to be absent there too. Prints file counts and booleans only.
 */
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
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
const ok = Object.keys(clientHits).length === 0 && serverSdk === 0;
process.stdout.write(
  `${JSON.stringify({ gate: "mail-bundle", ok, clientFiles: client.length, serverFiles: server.length, clientMarkerHits: clientHits, serverFilesWithResendSdk: serverSdk }, null, 1)}\n`,
);
process.exit(ok ? 0 : 1);

/**
 * Teka Edu Phase 09-B, batch 3: write and verify the production approval envelopes OFFLINE, on the owner's Mac, with the
 * exact code of the release (scripts/v2/release-lib.ts, src/server/v2/application/importer.ts). It reads no secret, opens
 * no network connection and never touches a key: signing is done by owner-envelope.sh with the owner's own key.
 *
 *   tsx docs/v2-phase09b/batch3/envelope-tool.ts subject <kind> [subject options]
 *   tsx docs/v2-phase09b/batch3/envelope-tool.ts write   <kind> <dir> --operator O --approved-by B --reference R
 *       --system-identifier N [--actor-user-id UUID] [--valid-hours H] [subject options]
 *   tsx docs/v2-phase09b/batch3/envelope-tool.ts verify  <kind> <dir> --operator O --system-identifier N --pin HEX64 [subject options]
 *
 * kind: calendar | publish | invite | activate-read-only | activate-on
 * subject options: publish --package DIR --audio-gate F --audio-state F; invite --household-id UUID [--time-zone Z];
 *   activate --manifest-digests d1[,d2...] (the exact sorted list recorded in production; default: the pilot manifest).
 *   publish  --manifest-digests d1[,d2...] (Phase 10-A TD-87: the exact sorted list recorded in production BEFORE this
 *            publication; default: the pilot manifest, i.e. the state after batch 3). The envelope names that list plus the
 *            package's own manifest (publishManifestSet), which is what publishProduction requires.
 *
 * The subject of every kind is computed here exactly as v2-release.ts --production computes it (calendar: packageDigest of
 * the foundations package of this tree; publish: sha256 of package.json, after the same package and audio-gate checks;
 * invite: digestOf({action:"invite", householdId, timeZone}); activate: digestOf({action:"activate", ...switchesFor(state)})).
 * `verify` runs verifyProductionApproval itself (the function the production tool runs before its typed confirmation).
 */
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { parseArgs } from "node:util";
import { packageDigest, readFoundationsPackage } from "../../../src/server/v2/application/importer";
import {
  digestOf,
  loadPackage,
  parseInvitation,
  PRODUCTION_APPROVAL_SCHEMA,
  publishManifestSet,
  switchesFor,
  verifyAudioBinding,
  verifyProductionApproval,
} from "../../../scripts/v2/release-lib";

const PILOT_MANIFEST = "758206a9e8495afb3c141ad42d12e64024f5da1b64f58598a0f4ad3cf69fc8c4";
const KINDS = ["calendar", "publish", "invite", "activate-read-only", "activate-on"] as const;
type Kind = (typeof KINDS)[number];
const HEX64 = /^[0-9a-f]{64}$/;

function fail(msg: string): never {
  console.error(`[envelope-tool] REFUSED: ${msg}`);
  process.exit(2);
}

const { values: v, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    package: { type: "string" },
    "audio-gate": { type: "string" },
    "audio-state": { type: "string" },
    "household-id": { type: "string" },
    "time-zone": { type: "string", default: "Africa/Kinshasa" },
    "manifest-digests": { type: "string", default: PILOT_MANIFEST },
    operator: { type: "string" },
    "approved-by": { type: "string" },
    reference: { type: "string" },
    "system-identifier": { type: "string" },
    "actor-user-id": { type: "string" },
    "valid-hours": { type: "string", default: "12" },
    pin: { type: "string" },
  },
});
const [cmd, kindArg, dir] = positionals;
if (!KINDS.includes(kindArg as Kind)) fail(`kind must be one of ${KINDS.join(", ")}`);
const kind = kindArg as Kind;

type Subject = { action: "calendar" | "publish" | "invite" | "activate"; subjectSha256: string; manifestDigests: string[] | null; newManifestSha256: string | null; audioGateSha256: string | null };

/** --manifest-digests: a sorted, unique list of 64-hex digests (the list recorded in production). */
function digestList(): string[] {
  const list = v["manifest-digests"]!.split(",");
  if (!list.every((d) => HEX64.test(d)) || JSON.stringify(list) !== JSON.stringify([...new Set(list)].sort())) fail("--manifest-digests must be a sorted, unique list of 64-hex digests");
  return list;
}

async function subject(): Promise<Subject> {
  if (kind === "calendar") return { action: "calendar", subjectSha256: packageDigest(readFoundationsPackage()), manifestDigests: null, newManifestSha256: null, audioGateSha256: null };
  if (kind === "publish") {
    if (!v.package || !v["audio-gate"] || !v["audio-state"]) fail("publish needs --package, --audio-gate and --audio-state");
    const pkg = await loadPackage(v.package);
    const audio = verifyAudioBinding(pkg, { gate: v["audio-gate"], state: v["audio-state"] });
    // Phase 10-A TD-87: the served set after this publication = every manifest recorded in production + the new one
    // (publishProduction refuses any other list with approval_mismatch). Batch 3 (first publication) wrote [new] only,
    // which equals this rule with the pilot manifest as the new one; a later package needs the recorded list.
    const recorded = digestList();
    return { action: "publish", subjectSha256: pkg.packageSha256, manifestDigests: publishManifestSet(recorded, pkg.mediaManifestSha256), newManifestSha256: pkg.mediaManifestSha256, audioGateSha256: audio.gateSha256 };
  }
  if (kind === "invite") {
    if (!v["household-id"]) fail("invite needs --household-id");
    const i = parseInvitation(v["household-id"], v["time-zone"]!);
    return { action: "invite", subjectSha256: digestOf({ action: "invite", ...i }), manifestDigests: null, newManifestSha256: null, audioGateSha256: null };
  }
  const state = kind === "activate-on" ? "on" : "read-only";
  const list = digestList();
  return { action: "activate", subjectSha256: digestOf({ action: "activate", ...switchesFor(state) }), manifestDigests: list, newManifestSha256: null, audioGateSha256: null };
}

async function main(): Promise<void> {
  const s = await subject();
  if (cmd === "subject") {
    console.log(JSON.stringify({ kind, action: s.action, subjectSha256: s.subjectSha256, manifestDigests: s.manifestDigests, audioGateSha256: s.audioGateSha256 }));
    return;
  }
  if (!dir) fail("a directory is required");
  if (!v.operator || !v["system-identifier"]) fail("--operator and --system-identifier are required");
  if (cmd === "write") {
    if (!v["approved-by"] || !v.reference) fail("--approved-by and --reference are required");
    if (kind === "publish" && !v["actor-user-id"]) fail("publish needs --actor-user-id (the owner's account UUID)");
    const hours = Number(v["valid-hours"]);
    if (!Number.isInteger(hours) || hours < 1 || hours > 23) fail("--valid-hours must be 1..23");
    const file = path.join(dir, "approval.json");
    if (existsSync(file)) fail(`${file} exists: nothing is overwritten`);
    mkdirSync(dir, { recursive: true, mode: 0o755 });
    // approvedAt one minute in the past (a clock a little behind on WEB must not see a future approval).
    const now = Date.now() - 60_000;
    const approval = {
      schema: PRODUCTION_APPROVAL_SCHEMA,
      action: s.action,
      subjectSha256: s.subjectSha256,
      manifestDigests: s.manifestDigests,
      purpose: "canonical_production",
      databaseName: "teka_production",
      clusterSystemIdentifier: v["system-identifier"],
      operator: v.operator,
      approvedBy: v["approved-by"],
      approvalReference: v.reference,
      approvedAt: new Date(now).toISOString(),
      expiresAt: new Date(now + hours * 3600_000).toISOString(),
      actorUserId: kind === "publish" ? v["actor-user-id"]!.toLowerCase() : null,
      attestsNoFictionalContent: true,
      attestsBackupReceipt: true,
      ...(kind === "publish" ? { audioGateSha256: s.audioGateSha256 } : {}),
    };
    writeFileSync(file, JSON.stringify(approval, null, 2) + "\n", { mode: 0o644, flag: "wx" });
    console.log(JSON.stringify({ written: file, ...approval }));
    return;
  }
  if (cmd === "verify") {
    if (!v.pin || !HEX64.test(v.pin)) fail("--pin must be the 64-hex SPKI pin");
    const a = verifyProductionApproval(
      { approval: path.join(dir, "approval.json"), signature: path.join(dir, "approval.sig"), key: path.join(dir, "approver.pem") },
      { action: s.action, subjectSha256: s.subjectSha256, newManifestSha256: s.newManifestSha256, operator: v.operator, clusterSystemIdentifier: v["system-identifier"], audioGateSha256: s.audioGateSha256 },
      v.pin,
    );
    // TD-87 review MINOR 1: the signed list must be exactly the one this tool computes for these options (production checks
    // it against the database again; this catches a stale --manifest-digests offline, before the owner transfers it).
    if (JSON.stringify(a.manifestDigests) !== JSON.stringify(s.manifestDigests)) fail(`manifestDigests ${JSON.stringify(a.manifestDigests)} differ from the expected ${JSON.stringify(s.manifestDigests)}`);
    console.log(JSON.stringify({ verified: true, kind, action: a.action, subjectSha256: a.subjectSha256, manifestDigests: a.manifestDigests, approvalSha256: a.approvalSha256, keySha256: a.keySha256, expiresAt: a.expiresAt }));
    return;
  }
  fail("command must be subject, write or verify");
}

main().catch((e: unknown) => {
  const code = e && typeof e === "object" && "code" in e ? String((e as { code: unknown }).code) : "error";
  const detail = e && typeof e === "object" && "detail" in e ? String((e as { detail: unknown }).detail ?? "") : "";
  fail(`${code}${detail ? ` (${detail})` : ""}`);
});

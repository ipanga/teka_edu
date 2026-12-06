/**
 * Phase 05-C: synthetic MATERIALS for the one-shot signed operator rehearsal (operator.sh). Offline: run by operator.sh in a throw-away
 * tools container with `--network none`; it never opens a connection, never reads a secret and never touches production code paths.
 * It writes only below /work (the run directory's opwork/):
 *   keys <dir>                   a fresh Ed25519 key pair (approver.key 0600 + approver.pem); prints the SPKI sha256 pin
 *   package <pkgdir> <store>     synthetic canonical package A (+ its immutable <store>/<manifest sha>/ entry); prints the manifest digest
 *   envelope <json>              one owner-style PRODUCTION approval envelope + detached signature (schema from release-lib, validated
 *                                with the library's own productionApproval before signing)
 * The subject digests an envelope must name are NOT computed here: operator.sh reads them from the real CLI's own dry run.
 * Output: one JSON line per command; failures print only a code.
 *
 * The package builder mirrors makePackage() of stages.ts (which cannot be imported: it runs main() on load, and the running `run`
 * rig must not be edited). Once no rig is running, both can share one module.
 */
import { createPrivateKey, createPublicKey, generateKeyPairSync, randomUUID, sign } from "node:crypto";
import { cpSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { PRODUCTION_DATABASE } from "../../../src/server/config/production";
import { readFoundationsPackage } from "../../../src/server/v2/application/importer";
import { PILOT_AUDIO_TEXT_FIELD, PILOT_MEDIA_RELEASE_ELIGIBILITY, PILOT_MEDIA_RELEASE_SCHEMA } from "../../../src/server/v2/pilot/media";
import { calendarDayOn, expandCalendar } from "../../../src/server/v2/planning/calendar";
import { civilDateInTimeZone } from "../../../src/shared/contracts/v2/calendar";
import { mediaRefKey } from "../../../src/shared/contracts/v2/media";
import { pilotLesson, pilotMediaUses } from "../../../src/shared/contracts/v2/pilot";
import { PILOT_FIXTURE_CALENDAR_PROFILE_ID } from "../../../src/shared/contracts/v2/pilot-transport";
import { digestOf, PACKAGE_SCHEMA, type PRODUCTION_ACTIONS, PRODUCTION_APPROVAL_MAX_MS, PRODUCTION_APPROVAL_SCHEMA, productionApproval, sha256 } from "../release-lib";

const out = (v: unknown) => console.info(JSON.stringify(v));
class Refused extends Error {
  constructor(readonly code: string) {
    super(code);
  }
}
const need = <T>(v: T | undefined | null, code: string): T => {
  if (v === undefined || v === null || v === "") throw new Refused(code);
  return v;
};
/** Everything is written below /work and nowhere else. */
const inWork = (p: string): string => {
  const r = path.resolve(p);
  if (r !== "/work" && !r.startsWith("/work/")) throw new Refused("path_outside_work");
  return r;
};

function keys(dir: string): { keySha256: string } {
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  const { privateKey, publicKey } = generateKeyPairSync("ed25519");
  writeFileSync(path.join(dir, "approver.key"), privateKey.export({ type: "pkcs8", format: "pem" }), { mode: 0o600 });
  writeFileSync(path.join(dir, "approver.pem"), publicKey.export({ type: "spki", format: "pem" }));
  return { keySha256: sha256(publicKey.export({ type: "spki", format: "der" })) };
}

const FIXTURE_DAYS: [string, string] = ["2026-09-02", "2026-09-03"];
/** The two latest eligible school days on or before today (Kinshasa) when inside the academic year, else the fixed fixture days; each re-checked. */
function rehearsalDays(): [string, string] {
  const config = need(readFoundationsPackage().calendar?.config, "calendar_missing");
  const cal = expandCalendar(config);
  const today = civilDateInTimeZone(Date.now(), "Africa/Kinshasa");
  const past = cal.days.filter((d) => d.eligible && d.date <= today).map((d) => d.date);
  let picked: [string, string] = FIXTURE_DAYS;
  if (today >= config.range.start && today <= config.range.end && past.length >= 2) picked = [past[past.length - 2]!, past[past.length - 1]!];
  for (const d of picked) if (calendarDayOn(cal, d)?.eligible !== true) throw new Refused("rehearsal_day_ineligible");
  return picked;
}

function makePackage(pkgDir: string, store: string): { manifestSha256: string; storeEntry: string; editions: number } {
  const raw = JSON.parse(readFileSync(path.join(process.cwd(), "content/v2/pilot/ps-les-mots-du-jardin.json"), "utf8")) as { lesson: unknown };
  const pin = (v: unknown): unknown => {
    if (Array.isArray(v)) return v.map(pin);
    if (!v || typeof v !== "object") return v;
    const o: Record<string, unknown> = Object.fromEntries(Object.entries(v).map(([k, x]) => [k, pin(x)]));
    if (typeof o.mediaId === "string" && typeof o.version === "number" && !("sha256" in o)) o.sha256 = sha256(`${o.mediaId}@${String(o.version)}`);
    return o;
  };
  const lesson = pilotLesson.parse(pin(raw.lesson));
  const activities = new Map(lesson.activities.map((a) => [a.key, a] as const));
  const assets = new Map<string, Record<string, unknown>>();
  const files: [string, Buffer][] = [];
  for (const u of pilotMediaUses(lesson)) {
    const key = mediaRefKey(u.ref);
    if (assets.has(key)) continue;
    const bytes = Buffer.from(`${u.ref.mediaId}@${String(u.ref.version)}`);
    const common = { mediaId: u.ref.mediaId, version: u.ref.version, sha256: u.ref.sha256, bytes: bytes.length, releaseEligibility: PILOT_MEDIA_RELEASE_ELIGIBILITY };
    if (u.kind === "illustration") assets.set(key, { ...common, kind: "illustration", mime: "image/png", altFr: "Illustration synthétique du jardin", widthPx: 256, heightPx: 256 });
    else {
      const field = Object.hasOwn(PILOT_AUDIO_TEXT_FIELD, u.role) ? PILOT_AUDIO_TEXT_FIELD[u.role as keyof typeof PILOT_AUDIO_TEXT_FIELD] : null;
      const text = field ? activities.get(u.activityKey)?.[field] : undefined;
      assets.set(key, { ...common, kind: "audio", mime: "audio/mpeg", transcriptFr: typeof text === "string" ? text : "Transcription synthétique", durationMs: 1200 });
    }
    files.push([`${u.ref.sha256}.${u.kind === "illustration" ? "png" : "mp3"}`, bytes]);
  }
  const manifest = JSON.stringify({ schema: PILOT_MEDIA_RELEASE_SCHEMA, assets: [...assets.values()] });
  const manifestSha256 = sha256(manifest);
  mkdirSync(pkgDir, { recursive: true });
  for (const [name, bytes] of files) writeFileSync(path.join(pkgDir, name), bytes);
  writeFileSync(path.join(pkgDir, "manifest.json"), manifest);
  const [earlier, later] = rehearsalDays();
  const edition = (key: string, date: string) => ({ lessonKey: key, versionNo: 1, grade: "PS", date, slot: 1, supersedes: null, resumePolicy: null, contentPin: digestOf(lesson), content: lesson });
  const editions = [edition("p05c-op-ps-hier", earlier), edition("p05c-op-ps-aujourdhui", later)];
  const f = readFoundationsPackage();
  writeFileSync(
    path.join(pkgDir, "package.json"),
    JSON.stringify({ schema: PACKAGE_SCHEMA, contentOrigin: "canonical", sourceReleaseId: f.release.releaseId, calendar: { profileId: PILOT_FIXTURE_CALENDAR_PROFILE_ID, versionNo: 1 }, editions }),
  );
  // The immutable store entry the app resolves: <store>/<manifest sha>/{manifest.json, media}; operator.sh makes it read-only afterwards.
  const storeEntry = path.join(store, manifestSha256);
  mkdirSync(storeEntry, { recursive: true });
  for (const name of [...files.map(([n]) => n), "manifest.json"]) cpSync(path.join(pkgDir, name), path.join(storeEntry, name));
  return { manifestSha256, storeEntry, editions: editions.length };
}

type EnvelopeSpec = {
  keyDir: string;
  outDir: string;
  name: string;
  action: (typeof PRODUCTION_ACTIONS)[number];
  subjectSha256: string;
  operator: string;
  clusterSystemIdentifier: string;
  manifestDigests: string[] | null;
  attestsBackupReceipt: boolean;
  attestsNoFictionalContent: boolean;
  withActor: boolean;
  approvedOffsetSec: number;
  validForSec: number;
};

function envelope(spec: EnvelopeSpec): Record<string, unknown> {
  const now = Date.now();
  const approvedAt = new Date(now + spec.approvedOffsetSec * 1000);
  const expiresAt = new Date(approvedAt.getTime() + spec.validForSec * 1000);
  if (spec.validForSec * 1000 > PRODUCTION_APPROVAL_MAX_MS) throw new Refused("validity_over_policy_maximum");
  const body = {
    schema: PRODUCTION_APPROVAL_SCHEMA,
    action: spec.action,
    subjectSha256: spec.subjectSha256,
    manifestDigests: spec.manifestDigests,
    purpose: "canonical_production",
    databaseName: PRODUCTION_DATABASE.database,
    clusterSystemIdentifier: spec.clusterSystemIdentifier,
    operator: spec.operator,
    approvedBy: "p05c lab owner (synthetic)",
    approvalReference: `p05c-op-${spec.name}`.slice(0, 80),
    approvedAt: approvedAt.toISOString(),
    expiresAt: expiresAt.toISOString(),
    actorUserId: spec.withActor ? randomUUID() : null,
    attestsNoFictionalContent: spec.attestsNoFictionalContent,
    attestsBackupReceipt: spec.attestsBackupReceipt,
  };
  // The library's own strict schema: a drifted harness fails here, with a code, instead of inside the CLI.
  if (!productionApproval.safeParse(body).success) throw new Refused("envelope_schema_drift");
  if (!/^[a-z0-9-]{1,40}$/.test(spec.name)) throw new Refused("name");
  const bytes = JSON.stringify(body);
  const dir = inWork(spec.outDir);
  mkdirSync(dir, { recursive: true });
  const signature = sign(null, Buffer.from(bytes), createPrivateKey(readFileSync(path.join(inWork(spec.keyDir), "approver.key")))).toString("base64");
  writeFileSync(path.join(dir, `${spec.name}.json`), bytes);
  writeFileSync(path.join(dir, `${spec.name}.sig`), signature);
  const pin = sha256(createPublicKey(readFileSync(path.join(inWork(spec.keyDir), "approver.pem"))).export({ type: "spki", format: "der" }));
  return { name: spec.name, action: spec.action, approvalSha256: sha256(bytes), keySha256: pin, approvedAt: body.approvedAt, expiresAt: body.expiresAt, validForSec: spec.validForSec, attestsBackupReceipt: spec.attestsBackupReceipt, manifestDigests: spec.manifestDigests?.length ?? null };
}

function main(argv: string[]): void {
  const [cmd, ...a] = argv;
  switch (cmd) {
    case "keys":
      return out({ cmd, ...keys(inWork(need(a[0], "usage"))) });
    case "package": {
      const r = makePackage(inWork(need(a[0], "usage")), inWork(need(a[1], "usage")));
      return out({ cmd, ...r });
    }
    case "envelope": {
      const spec = JSON.parse(need(a[0], "usage")) as EnvelopeSpec;
      return out({ cmd, ...envelope(spec) });
    }
    default:
      throw new Refused("usage");
  }
}

try {
  main(process.argv.slice(2));
} catch (e) {
  console.error(JSON.stringify({ failed: true, code: e instanceof Refused ? e.code : "unexpected_error" }));
  process.exit(2);
}

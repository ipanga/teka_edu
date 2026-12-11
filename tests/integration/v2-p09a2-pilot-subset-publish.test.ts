/**
 * Phase 09-A.2 (RELEASE TASK 2): packages built by the production package builder in PILOT-SUBSET mode
 * (scripts/v2/package-builder/pilot-release.ts) go through the EXISTING signed publication path with no special case:
 * release-lib loadPackage -> verifyAudioBinding (TD-72) -> a signed (Ed25519, synthetic test key) LOCAL rehearsal
 * approval naming the gate -> withRehearsal + publishPackage, the code `scripts/operator/v2-release.ts publish` runs.
 * Own disposable database SEALED canonical_rehearsal, with the repository's real foundations imported and its calendar
 * published (the builder's package names that release and calendar). FICTIF media (tests/support/pilot-subset-fixture.ts).
 *
 * Proves: the eligible subset publishes, the excluded lesson is absent; an envelope without audioGateSha256 (written
 * before 09-A.2) or naming another gate is refused with nothing written; a content-only correction built by the builder
 * publishes as @2 next to @1; a rollback built by the builder publishes as @3 with the @1 content; the history rows stay.
 */
import { generateKeyPairSync, randomUUID, sign } from "node:crypto";
import { chmodSync, copyFileSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { importFoundationsDraftInTransaction, packageDigest, readFoundationsPackage } from "@/server/v2/application/importer";
import { sealDatabasePurpose } from "../../scripts/operator/seal-purpose-lib";
import { ledgerText, parseLedger, priorManifestFrom, releaseManifestFrom, sha256 } from "../../scripts/v2/package-builder/lib";
import { buildPilotRelease, type PilotBuildOptions } from "../../scripts/v2/package-builder/pilot-release";
import {
  appendedPins,
  APPROVAL_SCHEMA,
  digestOf,
  EXERCISE_ENV,
  EXERCISE_VALUE,
  loadPackage,
  publishCalendarRelease,
  publishPackage,
  ReleaseRefused,
  verifyApproval,
  verifyAudioBinding,
  withRehearsal,
  type LoadedPackage,
} from "../../scripts/v2/release-lib";
import { writePilotFixture, type PilotFixture } from "../support/pilot-subset-fixture";
import { fixtureExec } from "./helpers/scenario";
import { createTestDb, type TestDb } from "./helpers/test-db";

let t: TestDb;
let work: string;
let store: string;
const OPERATOR = "FICTIF operateur 09-A.2";
const keys = generateKeyPairSync("ed25519");
const KEY_PIN = sha256(keys.publicKey.export({ type: "spki", format: "der" }));
const renv = () => ({ TEKA_ENV: "test", [EXERCISE_ENV]: EXERCISE_VALUE, DATABASE_MIGRATOR_URL: t.migratorUrl });
const EXCLUDED = "pilot.ps.les-mots-du-jardin";
const TARGET = "pilot.september.LSN2-PS-9002";

function install(dir: string): string {
  const digest = sha256(readFileSync(path.join(dir, "manifest.json")));
  const target = path.join(store, digest);
  chmodSync(store, 0o755);
  try {
    try {
      mkdirSync(target);
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code === "EEXIST") return digest;
      throw e;
    }
    for (const f of readdirSync(dir)) if (f !== "package.json" && f !== "release-manifest.json") copyFileSync(path.join(dir, f), path.join(target, f));
    for (const f of readdirSync(target)) chmodSync(path.join(target, f), 0o444);
    chmodSync(target, 0o555);
  } finally {
    chmodSync(store, 0o555);
  }
  return digest;
}

/** A synthetic signed rehearsal approval; `gate` undefined = the member is absent (an envelope written before 09-A.2). */
function approvalFor(pkg: LoadedPackage, gate: string | undefined) {
  const dir = mkdtempSync(path.join(work, "approval-"));
  const now = Date.now();
  const doc: Record<string, unknown> = {
    schema: APPROVAL_SCHEMA,
    action: "publish",
    subjectSha256: pkg.packageSha256,
    mediaManifestSha256: pkg.mediaManifestSha256,
    purpose: "canonical_rehearsal",
    databaseName: t.name,
    operator: OPERATOR,
    approvedBy: "FICTIF approbateur de test",
    approvalReference: "FICTIF-09A2-SUBSET",
    approvedAt: new Date(now - 60_000).toISOString(),
    expiresAt: new Date(now + 3_600_000).toISOString(),
    actorUserId: randomUUID(),
    attestsNoFictionalContent: true,
    acknowledgesProvisionalCurriculum: false,
  };
  if (gate !== undefined) doc.audioGateSha256 = gate;
  const bytes = JSON.stringify(doc);
  const files = { approval: path.join(dir, "approval.json"), signature: path.join(dir, "approval.sig"), key: path.join(dir, "approver.pem") };
  writeFileSync(files.approval, bytes);
  writeFileSync(files.signature, sign(null, Buffer.from(bytes), keys.privateKey).toString("base64"));
  writeFileSync(files.key, keys.publicKey.export({ type: "spki", format: "pem" }).toString());
  return files;
}

async function publish(dir: string, audio: PilotBuildOptions["audio"], envelopeGate?: string | null) {
  const pkg = await loadPackage(dir);
  const binding = verifyAudioBinding(pkg, audio);
  expect(install(dir)).toBe(pkg.mediaManifestSha256);
  const signed = envelopeGate === null ? undefined : (envelopeGate ?? binding.gateSha256);
  const a = verifyApproval(approvalFor(pkg, signed), { action: "publish", subjectSha256: pkg.packageSha256, mediaManifestSha256: pkg.mediaManifestSha256, operator: OPERATOR, databaseName: t.name, audioGateSha256: binding.gateSha256 }, KEY_PIN);
  return withRehearsal(renv(), (c) => publishPackage(c, pkg, a, store, binding));
}

const editions = async () =>
  (await fixtureExec(t, "select lesson_key as key, version_no as v from teka_v2_pilot.lesson_edition order by 1, 2")).rows as { key: string; v: number }[];
const code = async (p: Promise<unknown> | (() => unknown)) => {
  try {
    await (typeof p === "function" ? p() : p);
  } catch (e) {
    if (e instanceof ReleaseRefused) return e.code;
    throw e;
  }
  return "accepted";
};

const build = (f: PilotFixture, over: Partial<PilotBuildOptions> = {}): PilotBuildOptions => ({
  exportRoot: f.exportRoot,
  contentCommit: "0".repeat(40),
  pilotManifest: f.pilotManifest,
  sourceFiles: [f.sources],
  audio: { gate: f.gate, state: f.state },
  freezeSums: f.freezeSums,
  mediaRoot: f.mediaRoot,
  ledger: [],
  ledgerSha256: null,
  prior: [],
  firstRelease: true,
  builder: { commit: "1".repeat(40), dirty: false },
  out: path.join(work, `pkg-${randomUUID()}`),
  ...over,
});

beforeAll(async () => {
  t = await createTestDb("v2pilotsub");
  expect((await sealDatabasePurpose({ migratorUrl: t.migratorUrl, purpose: "canonical_rehearsal", execute: true })).status).toBe("sealed");
  work = realpathSync(mkdtempSync(path.join(tmpdir(), "teka-p09a2-subset-int-")));
  store = path.join(work, "store");
  mkdirSync(store);
  chmodSync(store, 0o555);
  // The repository's real foundations (the builder's package names this release and calendar), imported + published.
  const pkg = readFoundationsPackage();
  const c = new pg.Client({ connectionString: t.migratorUrl });
  await c.connect();
  try {
    await c.query("begin");
    const imported = await importFoundationsDraftInTransaction(c, pkg, { database: t.name, purpose: "canonical_rehearsal" });
    expect(await publishCalendarRelease(c, imported.releaseId, packageDigest(pkg))).toBe("published");
    await c.query("commit");
  } catch (e) {
    await c.query("rollback").catch(() => undefined);
    throw e;
  } finally {
    await c.end();
  }
});
afterAll(async () => {
  await t?.drop();
  if (work) {
    chmodSync(store, 0o755);
    for (const d of readdirSync(store)) chmodSync(path.join(store, d), 0o755);
    rmSync(work, { recursive: true, force: true });
  }
});

describe("builder pilot subset -> signed publication (canonical_rehearsal)", () => {
  let fx: PilotFixture;
  let first: PilotBuildOptions;
  let ledger: ReturnType<typeof parseLedger>;
  const history = (dirs: string[]) => ({
    prior: dirs.map((d) => priorManifestFrom(readFileSync(path.join(d, "manifest.json")))),
    releases: dirs.map((d) => releaseManifestFrom(readFileSync(path.join(d, "release-manifest.json")))),
  });

  beforeAll(async () => {
    fx = writePilotFixture(work, { states: { "2026-09-03-PS": "REGENERATION_REQUIRED" } });
    first = build(fx);
    await buildPilotRelease(first);
  });

  it("refuses an envelope without audioGateSha256 (written before 09-A.2) and one naming another gate; nothing written", async () => {
    expect(await code(publish(first.out, first.audio, null))).toBe("approval_mismatch");
    expect(await code(publish(first.out, first.audio, "b".repeat(64)))).toBe("approval_mismatch");
    expect(await editions()).toEqual([]);
  });

  it("publishes the eligible subset; the excluded lesson is absent; a repeat is unchanged", async () => {
    const r = await publish(first.out, first.audio);
    expect(r.map((x) => x.status)).toEqual(["published", "published"]);
    expect(await editions()).toEqual([
      { key: TARGET, v: 1 },
      { key: "pilot.september.LSN2-PS-9003", v: 1 },
    ]);
    expect((await editions()).some((e) => e.key === EXCLUDED)).toBe(false);
    const reasons = (await fixtureExec(t, "select reason from teka_v2_pilot.edition_event where kind = 'published'")).rows as { reason: string }[];
    expect(reasons.every((x) => x.reason.includes(`audio-gate:${fx.gateSha256}`))).toBe(true);
    expect((await publish(first.out, first.audio)).map((x) => x.status)).toEqual(["unchanged", "unchanged"]);
    const p1 = await loadPackage(first.out);
    ledger = parseLedger(ledgerText(appendedPins([], p1.editions)));
  });

  it("a builder correction (@2) and a builder rollback (@3 = @1 content) publish through the same path; history stays", async () => {
    const revised = writePilotFixture(work, { states: { "2026-09-03-PS": "REGENERATION_REQUIRED" }, revise: ["2026-09-01-PS"] });
    const corr = build(revised, { firstRelease: false, ledger, ledgerSha256: sha256(ledgerText(ledger)), ...history([first.out]) });
    await buildPilotRelease(corr);
    // Under a CURRENT gate where its audio is no longer eligible, the same correction package is refused.
    const regen = writePilotFixture(work, { states: { "2026-09-01-PS": "REGENERATION_REQUIRED", "2026-09-03-PS": "REGENERATION_REQUIRED" }, revise: ["2026-09-01-PS"] });
    expect(await code(async () => verifyAudioBinding(await loadPackage(corr.out), { gate: regen.gate, state: regen.state }))).toBe("audio_not_eligible");
    expect((await publish(corr.out, corr.audio)).map((x) => [x.lessonKey, x.versionNo, x.status])).toEqual([[TARGET, 2, "published"]]);
    const p2 = await loadPackage(corr.out);
    ledger = parseLedger(ledgerText([...ledger, ...appendedPins(ledger, p2.editions)]));

    const back = build(fx, { firstRelease: false, ledger, ledgerSha256: sha256(ledgerText(ledger)), ...history([first.out, corr.out]), only: ["2026-09-01-PS"] });
    await buildPilotRelease(back);
    expect((await publish(back.out, back.audio)).map((x) => [x.lessonKey, x.versionNo, x.status])).toEqual([[TARGET, 3, "published"]]);
    expect((await editions()).filter((e) => e.key === TARGET).map((e) => e.v)).toEqual([1, 2, 3]);
    const pins = (await fixtureExec(t, "select version_no as v, content_sha256 as pin from teka_v2_pilot.lesson_edition where lesson_key = $1 order by 1", [TARGET])).rows as { v: number; pin: string }[];
    expect(pins[2]!.pin).toBe(pins[0]!.pin);
    expect(pins[1]!.pin).not.toBe(pins[0]!.pin);
    const p1 = await loadPackage(first.out);
    expect(digestOf((await loadPackage(back.out)).editions[0]!.content)).toBe(digestOf(p1.editions.find((e) => e.lessonKey === TARGET)!.content));
  });
});

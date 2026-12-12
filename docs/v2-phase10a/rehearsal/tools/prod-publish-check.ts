/**
 * Phase 10-A TD-87 (LOCAL ONLY): the PRODUCTION publish core for an additive package, on the disposable rehearsal database,
 * inside ONE transaction that is always ROLLED BACK (nothing is written). It exercises what only the production path adds
 * to the shared publisher: verifyProductionApproval (production schema, Ed25519, pinned key; a LOCAL TEST key generated
 * here, never the owner's) and publishProduction (the approved manifestDigests must equal, exactly, every recorded manifest
 * plus the new one, and every one must verify in the read-only store). Not exercised: withProduction's connection, TLS and
 * target identity, the typed confirmation, the launcher (all unchanged since 91922b75).
 *
 *   DATABASE_MIGRATOR_URL=<local teka_test_p09a2_* url> tsx prod-publish-check.ts <keys dir> <package> <gate> <state> <store>
 * Output: one JSON line per case: {case, outcome: "published:N" | "refused:<code>"}.
 */
import { createPrivateKey, createPublicKey, createHash, generateKeyPairSync, randomUUID, sign } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import pg from "pg";
import {
  loadPackage,
  PRODUCTION_APPROVAL_SCHEMA,
  publishProduction,
  recordedManifests,
  ReleaseRefused,
  verifyAudioBinding,
  verifyProductionApproval,
} from "../../../../scripts/v2/release-lib";

const [keys, pkgDir, gate, state, store] = process.argv.slice(2);
const url = process.env.DATABASE_MIGRATOR_URL ?? "";
if (!keys || !pkgDir || !gate || !state || !store || ![keys, pkgDir, gate, state, store].every((p) => path.isAbsolute(p)) || !/\/teka_test_p09a2_[a-z0-9_]+$/.test(url)) {
  console.error("usage: local teka_test_p09a2_* database and absolute paths only");
  process.exit(2);
}
const sha = (b: Buffer | string) => createHash("sha256").update(b).digest("hex");
const CLUSTER = "7000000000000000001"; // FICTIF rehearsal cluster identifier

async function main(): Promise<void> {
  mkdirSync(keys!, { recursive: true, mode: 0o700 });
  if (!existsSync(path.join(keys!, "prod-test.key"))) {
    const kp = generateKeyPairSync("ed25519");
    writeFileSync(path.join(keys!, "prod-test.key"), kp.privateKey.export({ type: "pkcs8", format: "pem" }), { mode: 0o600, flag: "wx" });
    writeFileSync(path.join(keys!, "prod-test.pem"), kp.publicKey.export({ type: "spki", format: "pem" }), { flag: "wx" });
  }
  const keyFile = path.join(keys!, "prod-test.pem");
  const pin = sha(createPublicKey(readFileSync(keyFile)).export({ type: "spki", format: "der" }));
  const pkg = await loadPackage(pkgDir!);
  const audio = verifyAudioBinding(pkg, { gate: gate!, state: state! });
  const c = new pg.Client({ connectionString: url, application_name: "teka-v2-release-prodcheck" });
  await c.connect();
  try {
    const recorded = (await recordedManifests(c)).sort();
    const cases: { name: string; digests: string[] }[] = [
      { name: "new-manifest-only", digests: [pkg.mediaManifestSha256] },
      { name: "recorded-plus-new", digests: [...new Set([...recorded, pkg.mediaManifestSha256])].sort() },
    ];
    console.info(JSON.stringify({ recorded, newManifest: pkg.mediaManifestSha256, subject: pkg.packageSha256, editions: pkg.editions.length, keyPin: pin }));
    /** verifyProductionApproval + publishProduction in ONE transaction, always rolled back. */
    const attempt = async (files: { approval: string; signature: string; key: string }, keyPin: string, operator: string, cluster: string): Promise<string> => {
      await c.query("begin");
      try {
        const a = verifyProductionApproval(files, { action: "publish", subjectSha256: pkg.packageSha256, newManifestSha256: pkg.mediaManifestSha256, operator, clusterSystemIdentifier: cluster, audioGateSha256: audio.gateSha256 }, keyPin);
        await c.query("select pg_advisory_xact_lock(hashtextextended('teka.v2release.operator', 0))");
        const r = await publishProduction(c, pkg, a, store!, audio);
        return `published:${r.filter((x) => x.status === "published").length}`;
      } catch (e) {
        return e instanceof ReleaseRefused ? `refused:${e.code}` : `error:${e instanceof Error ? e.name : "unknown"}`;
      } finally {
        await c.query("rollback");
      }
    };
    for (const k of cases) {
      const now = Date.now();
      const body = {
        schema: PRODUCTION_APPROVAL_SCHEMA,
        action: "publish",
        subjectSha256: pkg.packageSha256,
        manifestDigests: k.digests,
        purpose: "canonical_production",
        databaseName: "teka_production",
        clusterSystemIdentifier: CLUSTER,
        operator: "FICTIF operateur 10-A",
        approvedBy: "FICTIF approbateur (cle de test locale)",
        approvalReference: `FICTIF-10A-${k.name}`,
        approvedAt: new Date(now - 60_000).toISOString(),
        expiresAt: new Date(now + 3_600_000).toISOString(),
        actorUserId: randomUUID(),
        attestsNoFictionalContent: true,
        attestsBackupReceipt: true,
        audioGateSha256: audio.gateSha256,
      };
      const text = JSON.stringify(body);
      const files = { approval: path.join(keys!, `${k.name}.json`), signature: path.join(keys!, `${k.name}.sig`), key: keyFile };
      writeFileSync(files.approval, text);
      writeFileSync(files.signature, sign(null, Buffer.from(text), createPrivateKey(readFileSync(path.join(keys!, "prod-test.key")))).toString("base64"));
      console.info(JSON.stringify({ case: k.name, manifestDigests: k.digests, outcome: await attempt(files, pin, body.operator, CLUSTER), rolledBack: true }));
    }
    // Owner-kit envelopes (owner-kit-check.sh): written by docs/v2-phase09b/batch3/envelope-tool.ts and signed with openssl
    // exactly as owner-envelope.sh does, with a throw-away key. KIT_DIRS="name=dir,name=dir".
    for (const item of (process.env.KIT_DIRS ?? "").split(",").filter(Boolean)) {
      const [name, dir] = item.split("=") as [string, string];
      const files = { approval: path.join(dir, "approval.json"), signature: path.join(dir, "approval.sig"), key: path.join(dir, "approver.pem") };
      const a = JSON.parse(readFileSync(files.approval, "utf8")) as { operator: string; clusterSystemIdentifier: string; manifestDigests: string[] };
      const kitPin = sha(createPublicKey(readFileSync(files.key)).export({ type: "spki", format: "der" }));
      console.info(JSON.stringify({ case: `kit-${name}`, manifestDigests: a.manifestDigests, outcome: await attempt(files, kitPin, a.operator, a.clusterSystemIdentifier), rolledBack: true }));
    }
  } finally {
    await c.end();
  }
}

main().catch((e: unknown) => {
  console.error(JSON.stringify({ ok: false, error: e instanceof Error ? `${e.name}: ${e.message}`.slice(0, 300) : "error" }));
  process.exit(1);
});

/**
 * tsx scripts/v2/release.selftest.ts : offline checks of release-lib guards. No database, no network; writes only
 * into a fresh temporary directory. The SQL paths are NOT exercised here.
 */
import assert from "node:assert/strict";
import { generateKeyPairSync, sign } from "node:crypto";
import { chmodSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import type pg from "pg";
import { importFoundationsDraftInTransaction, packageDigest, readFoundationsPackage, V2ImportError, type V2ImportPackage } from "../../src/server/v2/application/importer";
import {
  activateProduction,
  APPROVAL_SCHEMA,
  appendedPins,
  assertApprovedManifestSet,
  assertSwitchTransition,
  calendarProduction,
  digestOf,
  switchStateOf,
  assertExercise,
  assertProductionEnv,
  assertProductionPurpose,
  assertPurpose,
  PRODUCTION_APPROVAL_SCHEMA,
  PRODUCTION_OPT_IN_VALUE,
  productionRequested,
  publishManifestSet,
  verifyProductionApproval,
  withProduction,
  fictionMarkers,
  MAX_MANIFESTS,
  parseInvitation,
  readBundleFile,
  rejectDuplicateKeys,
  ReleaseRefused,
  sha256,
  switchesFor,
  verifyApproval,
  verifyManifestStore,
} from "./release-lib";

const refused = (code: string, fn: () => unknown) => assert.throws(fn, (e: unknown) => e instanceof ReleaseRefused && e.code === code, code);

const env = {
  TEKA_V2_RELEASE_EXERCISE: "local_rehearsal_only",
  TEKA_ENV: "test",
  DATABASE_MIGRATOR_URL: "postgres://teka_migrator:x@127.0.0.1:5433/teka_test_release1",
};
assert.equal(assertExercise(env).database, "teka_test_release1");
for (const bad of [
  { ...env, TEKA_V2_RELEASE_EXERCISE: undefined },
  { ...env, TEKA_ENV: "production" },
  { ...env, NODE_ENV: "production" },
  { ...env, DATABASE_MIGRATOR_URL: "postgres://teka_migrator:x@db:5432/teka_production" },
  { ...env, DATABASE_MIGRATOR_URL: "postgres://teka_migrator:x@example.com/teka_test_release1" },
  { ...env, DATABASE_MIGRATOR_URL: "postgres://teka_app:x@127.0.0.1/teka_test_release1" },
]) {
  refused("exercise_guard", () => assertExercise(bad));
}
refused("production_refused", () => assertPurpose("canonical_production"));
refused("purpose_refused", () => assertPurpose("fictional_fixture"));
assertPurpose("canonical_rehearsal");

assert.equal(fictionMarkers({ contentOrigin: "canonical", titleFr: "Le jardin" }).length, 0);
assert.ok(fictionMarkers({ a: [{ contentOrigin: "test_fixture" }] }).length > 0);
assert.ok(fictionMarkers({ fictional: false }).length > 0);

const pin = { lessonKey: "ps.a", versionNo: 1, contentPin: "a".repeat(64) };
assert.deepEqual(appendedPins([], [pin]), [pin]);
assert.deepEqual(appendedPins([pin], [pin]), []);
refused("pin_rewrite", () => appendedPins([pin], [{ ...pin, contentPin: "b".repeat(64) }]));

parseInvitation("11111111-1111-4111-8111-111111111111", "Africa/Kinshasa");
refused("invitation_invalid", () => parseInvitation("x", "Africa/Kinshasa"));
refused("invitation_invalid", () => parseInvitation("11111111-1111-4111-8111-111111111111", "Europe/Paris"));
assert.deepEqual(Object.values(switchesFor("off")), [false, false, false, false]);

const dir = mkdtempSync(path.join(tmpdir(), "teka-release-selftest-"));
try {
  const file = (name: string, body: string) => {
    writeFileSync(path.join(dir, name), body);
    return path.join(dir, name);
  };
  file("real.json", "{}");
  symlinkSync(path.join(dir, "real.json"), path.join(dir, "link.json"));
  refused("unsafe_path", () => readBundleFile(dir, "link.json", 100));
  refused("unsafe_path", () => readBundleFile(dir, "../real.json", 100));
  refused("unsafe_path", () => readBundleFile(dir, "real.json", 1));

  const { publicKey, privateKey } = generateKeyPairSync("ed25519");
  const expect = { action: "invite" as const, subjectSha256: "c".repeat(64), mediaManifestSha256: null, operator: "op", databaseName: "teka_test_release1" };
  const body = JSON.stringify({
    schema: APPROVAL_SCHEMA,
    ...expect,
    purpose: "canonical_rehearsal",
    approvedBy: "Synthetic approver",
    approvalReference: "SELFTEST",
    approvedAt: "2026-01-01T00:00:00Z",
    expiresAt: "2026-01-03T00:00:00Z",
    actorUserId: null,
    attestsNoFictionalContent: false,
    acknowledgesProvisionalCurriculum: false,
  });
  const files = {
    approval: file("approval.json", body),
    signature: file("approval.sig", sign(null, Buffer.from(body), privateKey).toString("base64")),
    key: file("approver.pem", publicKey.export({ type: "spki", format: "pem" }).toString()),
  };
  const pinned = sha256(publicKey.export({ type: "spki", format: "der" }));
  const now = Date.parse("2026-01-02T00:00:00Z");
  assert.equal(verifyApproval(files, expect, pinned, now).approvedBy, "Synthetic approver");
  refused("approver_key_unpinned", () => verifyApproval(files, expect, undefined, now));
  refused("approval_mismatch", () => verifyApproval(files, { ...expect, operator: "other" }, pinned, now));
  refused("approval_expired", () => verifyApproval(files, expect, pinned, Date.parse("2026-02-01T00:00:00Z")));
  // Review 07-B.1 A-5: a correctly SIGNED approval with a duplicate key is refused (JSON.parse would keep the last one).
  const dupBody = body.replace(/\}$/, ',"approvalReference":"SELFTEST"}');
  const dup = { ...files, approval: file("approval-dup.json", dupBody), signature: file("approval-dup.sig", sign(null, Buffer.from(dupBody), privateKey).toString("base64")) };
  refused("invalid_json", () => verifyApproval(dup, expect, pinned, now));
  // Same key text in different objects, and inside string values, is not a duplicate.
  assert.deepEqual(rejectDuplicateKeys('{"a":{"a":1},"b":[{"a":2},{"a":3}],"c":"\\"a\\":"}'), undefined);
  refused("invalid_json", () => rejectDuplicateKeys('{"a":1,"b":{"x":1,"x":2}}', "t"));
  refused("invalid_json", () => rejectDuplicateKeys('{"\\u0061":1,"a":2}', "t"));
  // Review 07-B.1 A-4: exactly max bytes read, max+1 refused.
  const exact = file("exact.json", "x".repeat(64));
  assert.equal(readBundleFile(path.dirname(exact), "exact.json", 64).length, 64);
  refused("unsafe_path", () => readBundleFile(path.dirname(exact), "exact.json", 63));
  writeFileSync(files.approval, `${body} `);
  refused("signature_invalid", () => verifyApproval(files, expect, pinned, now));
} finally {
  rmSync(dir, { recursive: true, force: true });
}
console.info("[v2-release selftest] OK (offline guards only)");

/* ------------------------------------------------------------------ manifest store (offline, temp dir only) */

async function manifestStoreChecks(): Promise<void> {
  const base = realpathSync(mkdtempSync(path.join(tmpdir(), "teka-release-store-")));
  const asRoot = typeof process.getuid === "function" && process.getuid() === 0; // root ignores mode bits
  const manifest = (n: number) =>
    JSON.stringify({
      schema: "teka-v2-release-media/1",
      assets: [{ mediaId: `MED2-SELF-${n}`, version: 1, sha256: sha256(`bytes${n}`), bytes: 6, releaseEligibility: "invited_household_pilot", kind: "illustration", mime: "image/png", altFr: "Un jardin", widthPx: 256, heightPx: 256 }],
    });
  const lock = (p: string) => chmodSync(p, 0o555);
  const unlock = (p: string) => chmodSync(p, 0o755);
  const store = path.join(base, "store");
  const open = path.join(base, "open");
  try {
    mkdirSync(store);
    const put = (n: number, body = manifest(n)) => {
      const digest = sha256(body);
      mkdirSync(path.join(store, digest));
      writeFileSync(path.join(store, digest, "manifest.json"), body);
      lock(path.join(store, digest));
      return digest;
    };
    const d1 = put(1);
    const d2 = put(2);
    lock(store);
    const rejects = async (code: string, fn: () => Promise<unknown>) => {
      await assert.rejects(fn, (e: unknown) => e instanceof ReleaseRefused && e.code === code, code);
    };

    await verifyManifestStore(store, [d1, d2, d1]); // duplicates collapse

    // An earlier approval whose manifest is absent from the store.
    await rejects("manifest_store_entry", () => verifyManifestStore(store, [d1, sha256(manifest(9))]));
    // A manifest whose bytes no longer hash to the approved digest.
    if (!asRoot) {
      unlock(path.join(store, d2));
      writeFileSync(path.join(store, d2, "manifest.json"), manifest(3));
      lock(path.join(store, d2));
      await rejects("manifest_store_entry", () => verifyManifestStore(store, [d1, d2]));
    }
    // Hash matches but it is not a valid release manifest (wrong eligibility).
    unlock(store);
    const d4 = put(4, JSON.stringify({ schema: "teka-v2-release-media/1", assets: [{ ...((JSON.parse(manifest(4)) as { assets: object[] }).assets[0] as object), releaseEligibility: "other" }] }));
    // Fiction marker in an earlier manifest.
    const d5 = put(5, JSON.stringify({ ...(JSON.parse(manifest(5)) as object), fixture: true }));
    // A manifest directory that is a symlink.
    symlinkSync(path.join(store, d1), path.join(store, sha256("linked")));
    lock(store);
    await rejects("manifest_invalid", () => verifyManifestStore(store, [d1, d4]));
    await rejects("fiction_refused", () => verifyManifestStore(store, [d5]));
    await rejects("manifest_store_unsafe", () => verifyManifestStore(store, [sha256("linked")]));
    // More digests than the app tries per request.
    await rejects("manifest_candidates_exceeded", () => verifyManifestStore(store, Array.from({ length: MAX_MANIFESTS + 1 }, (_, i) => sha256(`m${i}`))));
    // A symlinked store, a missing store.
    symlinkSync(store, path.join(base, "store-link"));
    await rejects("manifest_store_unsafe", () => verifyManifestStore(path.join(base, "store-link"), [d1]));
    await rejects("manifest_store_unsafe", () => verifyManifestStore(path.join(base, "absent"), [d1]));
    // A store this process could modify is not read-only; a locked root holding the manifest itself is the app's legacy fallback.
    if (!asRoot) {
      mkdirSync(open);
      writeFileSync(path.join(open, "manifest.json"), manifest(6));
      await rejects("manifest_store_writable", () => verifyManifestStore(open, [sha256(manifest(6))]));
      lock(open);
      await verifyManifestStore(open, [sha256(manifest(6))]);
    }
  } finally {
    for (const p of [open, store]) {
      if (!existsSync(p)) continue;
      unlock(p);
      for (const n of readdirSync(p)) if (lstatSync(path.join(p, n)).isDirectory()) unlock(path.join(p, n));
    }
    rmSync(base, { recursive: true, force: true });
  }
}

/* ------------------------------------------------------------------ production path (offline: no secret read, no connection) */

async function productionChecks(): Promise<void> {
  const pk = generateKeyPairSync("ed25519");
  const pin = sha256(pk.publicKey.export({ type: "spki", format: "der" }));
  const good = {
    TEKA_V2_RELEASE_PRODUCTION: PRODUCTION_OPT_IN_VALUE,
    TEKA_ENV: "production",
    TEKA_CONFIRM_DATABASE: "teka_production",
    TEKA_EXPECTED_SYSTEM_IDENTIFIER: "7000000000000000001",
    TEKA_V2_PRODUCTION_APPROVER_KEY_SHA256: pin,
  };
  assertProductionEnv(good);
  // The image's immutable telemetry-disabled marker is the only BETTER_AUTH* variable allowed.
  assertProductionEnv({ ...good, BETTER_AUTH_TELEMETRY: "0" });
  for (const [bad, code] of [
    [{ ...good, BETTER_AUTH_TELEMETRY: "1" }, "production_env"],
    [{ ...good, BETTER_AUTH_TELEMETRY: "" }, "production_env"],
    [{ ...good, BETTER_AUTH_TELEMETRY: "00" }, "production_env"],
    [{ ...good, BETTER_AUTH_TELEMETRY: " 0" }, "production_env"],
    [{ ...good, better_auth_telemetry: "0" }, "production_env"],
    [{ ...good, Better_Auth_Telemetry: "0" }, "production_env"],
    [{ ...good, BETTER_AUTH_TELEMETRY: "0", BETTER_AUTH_SECRET: "x" }, "production_env"],
    [{ ...good, BETTER_AUTH_TELEMETRY: "0", BETTER_AUTH_TELEMETRY_DEBUG: "0" }, "production_env"],
    [{ ...good, BETTER_AUTH_TELEMETRY: "0", BETTER_AUTH_URL: "https://example.invalid" }, "production_env"],
    [{ ...good, BETTER_AUTH_TELEMETRY: "0", HTTPS_PROXY: "http://p" }, "production_env"],
    [{ ...good, BETTER_AUTH_TELEMETRY: "0", PGHOST: "x" }, "production_env"],
    [{ ...good, TEKA_V2_RELEASE_PRODUCTION: "yes" }, "production_not_enabled"],
    [{ ...good, TEKA_V2_RELEASE_PRODUCTION: undefined }, "production_not_enabled"],
    [{ ...good, TEKA_V2_RELEASE_EXERCISE: "local_rehearsal_only" }, "mode_conflict"],
    [{ ...good, TEKA_ENV: "test" }, "production_env"],
    [{ ...good, TEKA_CONFIRM_DATABASE: "teka_test_x" }, "production_env"],
    [{ ...good, TEKA_EXPECTED_SYSTEM_IDENTIFIER: undefined }, "production_env"],
    [{ ...good, TEKA_EXPECTED_SYSTEM_IDENTIFIER: "abc" }, "production_env"],
    [{ ...good, DATABASE_MIGRATOR_URL: "postgres://x" }, "production_env"],
    [{ ...good, BETTER_AUTH_URL: "https://example.invalid" }, "production_env"],
    [{ ...good, NEXT_PUBLIC_SITE_URL: "https://example.invalid" }, "production_env"],
    [{ ...good, RESEND_API_KEY: "x" }, "production_env"],
    [{ ...good, NODE_TLS_REJECT_UNAUTHORIZED: "0" }, "production_env"],
    [{ ...good, PGSSLMODE: "disable" }, "production_env"],
    [{ ...good, TEKA_V2_PRODUCTION_APPROVER_KEY_SHA256: undefined }, "approver_key_unpinned"],
    [{ ...good, TEKA_V2_PRODUCTION_APPROVER_KEY_SHA256: "z" }, "approver_key_unpinned"],
    [{ ...good, TEKA_V2_APPROVER_KEY_SHA256: pin }, "approver_key_unpinned"],
  ] as const) {
    refused(code, () => assertProductionEnv(bad));
  }
  // The rehearsal guard still refuses a production target, whatever the opt-in.
  refused("exercise_guard", () => assertExercise({ ...good, TEKA_V2_RELEASE_EXERCISE: "local_rehearsal_only", DATABASE_MIGRATOR_URL: "postgres://teka_migrator:x@10.20.0.2:5432/teka_production" }));
  assert.equal(productionRequested({}), false);
  assert.equal(productionRequested({ TEKA_V2_RELEASE_PRODUCTION: "" }), true);
  refused("purpose_refused", () => assertProductionPurpose("canonical_rehearsal"));
  refused("purpose_refused", () => assertProductionPurpose("fictional_fixture"));
  assertProductionPurpose("canonical_production");

  const m1 = "1".repeat(64);
  const m2 = "2".repeat(64);
  assert.deepEqual(publishManifestSet([m2, m1, m2], m1), [m1, m2]);
  assert.deepEqual(publishManifestSet([], m1), [m1]);
  refused("manifest_candidates_exceeded", () => publishManifestSet(Array.from({ length: MAX_MANIFESTS }, (_, i) => sha256(`r${i}`)), m1));
  // TD-4 (07-B.1): the store ceiling is no longer the per-request bound of 16; a 17th and the MAX_MANIFESTS-th are accepted.
  assert.ok(MAX_MANIFESTS >= 512);
  assert.equal(publishManifestSet(Array.from({ length: 16 }, (_, i) => sha256(`s${i}`)), m1).length, 17);
  assert.equal(publishManifestSet(Array.from({ length: MAX_MANIFESTS - 1 }, (_, i) => sha256(`t${i}`)), m1).length, MAX_MANIFESTS);
  assertApprovedManifestSet({ manifestDigests: [m1, m2] }, [m1, m2]);
  refused("approval_mismatch", () => assertApprovedManifestSet({ manifestDigests: [m1] }, [m1, m2]));
  refused("approval_mismatch", () => assertApprovedManifestSet({ manifestDigests: [m1, m2] }, [m1]));
  refused("approval_mismatch", () => assertApprovedManifestSet({ manifestDigests: null }, [m1]));

  const dir = mkdtempSync(path.join(tmpdir(), "teka-release-prod-selftest-"));
  try {
    const put = (name: string, body: string) => {
      writeFileSync(path.join(dir, name), body);
      return path.join(dir, name);
    };
    const subject = "c".repeat(64);
    const base = {
      schema: PRODUCTION_APPROVAL_SCHEMA,
      action: "publish",
      subjectSha256: subject,
      manifestDigests: [m1, m2],
      purpose: "canonical_production",
      databaseName: "teka_production",
      clusterSystemIdentifier: "7000000000000000001",
      operator: "op",
      approvedBy: "Synthetic approver",
      approvalReference: "SELFTEST",
      approvedAt: "2026-01-01T00:00:00Z",
      expiresAt: "2026-01-01T12:00:00Z",
      actorUserId: "11111111-1111-4111-8111-111111111111",
      attestsNoFictionalContent: true,
      attestsBackupReceipt: true,
    };
    const expect = { action: "publish" as const, subjectSha256: subject, newManifestSha256: m2, operator: "op", clusterSystemIdentifier: "7000000000000000001" };
    const now = Date.parse("2026-01-01T06:00:00Z");
    const files = (over: Record<string, unknown>, key = pk.privateKey) => {
      const body = JSON.stringify({ ...base, ...over });
      return {
        approval: put("approval.json", body),
        signature: put("approval.sig", sign(null, Buffer.from(body), key).toString("base64")),
        key: put("approver.pem", pk.publicKey.export({ type: "spki", format: "pem" }).toString()),
      };
    };
    // TD-72 (09-A.2): a publish envelope names the exact audio gate file (audioGateSha256); without it, refused.
    const gate = "e".repeat(64);
    assert.equal(verifyProductionApproval(files({ audioGateSha256: gate }), { ...expect, audioGateSha256: gate }, pin, now).approvedBy, "Synthetic approver");
    refused("approval_mismatch", () => verifyProductionApproval(files({}), { ...expect, audioGateSha256: gate }, pin, now));
    refused("approval_mismatch", () => verifyProductionApproval(files({ audioGateSha256: "f".repeat(64) }), { ...expect, audioGateSha256: gate }, pin, now));
    refused("approval_mismatch", () => verifyProductionApproval(files({ audioGateSha256: gate }), expect, pin, now));
    refused("approval_invalid", () => verifyProductionApproval(files({ audioGateSha256: "nothex" }), { ...expect, audioGateSha256: gate }, pin, now));
    refused("approver_key_unpinned", () => verifyProductionApproval(files({}), expect, undefined, now));
    refused("approver_key_unpinned", () => verifyProductionApproval(files({}), expect, "0".repeat(64), now));
    refused("signature_invalid", () => verifyProductionApproval(files({}, generateKeyPairSync("ed25519").privateKey), expect, pin, now));
    // A rehearsal envelope, another purpose, database, action, subject, operator or cluster never passes.
    refused("approval_invalid", () => verifyProductionApproval(files({ schema: APPROVAL_SCHEMA }), expect, pin, now));
    refused("approval_invalid", () => verifyProductionApproval(files({ purpose: "canonical_rehearsal" }), expect, pin, now));
    refused("approval_invalid", () => verifyProductionApproval(files({ databaseName: "teka_test_x" }), expect, pin, now));
    refused("approval_mismatch", () => verifyProductionApproval(files({ subjectSha256: "d".repeat(64) }), expect, pin, now));
    refused("approval_mismatch", () => verifyProductionApproval(files({ operator: "other" }), expect, pin, now));
    refused("approval_mismatch", () => verifyProductionApproval(files({ clusterSystemIdentifier: "7000000000000000002" }), expect, pin, now));
    // Manifest list: must name the new manifest, be sorted and unique, and be absent for non-publish actions.
    refused("approval_mismatch", () => verifyProductionApproval(files({ manifestDigests: [m1] }), expect, pin, now));
    refused("approval_mismatch", () => verifyProductionApproval(files({ manifestDigests: [m2, m1] }), expect, pin, now));
    refused("approval_mismatch", () => verifyProductionApproval(files({ manifestDigests: null }), expect, pin, now));
    refused("approval_mismatch", () => verifyProductionApproval(files({ action: "invite", manifestDigests: [m1] }), { ...expect, action: "invite", newManifestSha256: null }, pin, now));
    // calendar / activate are valid actions now, but only for the exact action; an unknown action never passes.
    refused("approval_mismatch", () => verifyProductionApproval(files({ action: "calendar", manifestDigests: null }), expect, pin, now));
    refused("approval_mismatch", () => verifyProductionApproval(files({ action: "activate" }), expect, pin, now));
    refused("approval_invalid", () => verifyProductionApproval(files({ action: "revoke" }), expect, pin, now));
    const cal = { ...expect, action: "calendar" as const, newManifestSha256: null };
    assert.equal(verifyProductionApproval(files({ action: "calendar", manifestDigests: null }), cal, pin, now).action, "calendar");
    refused("approval_mismatch", () => verifyProductionApproval(files({ action: "calendar", manifestDigests: [m1] }), cal, pin, now));
    refused("approval_mismatch", () => verifyProductionApproval(files({ action: "calendar", manifestDigests: null, audioGateSha256: "e".repeat(64) }), cal, pin, now));
    refused("approval_mismatch", () => verifyProductionApproval(files({ action: "calendar", manifestDigests: null, attestsBackupReceipt: false }), cal, pin, now));
    refused("approval_mismatch", () => verifyProductionApproval(files({ action: "calendar", manifestDigests: null, subjectSha256: "d".repeat(64) }), cal, pin, now));
    const act = { ...expect, action: "activate" as const, newManifestSha256: null };
    assert.equal(verifyProductionApproval(files({ action: "activate", manifestDigests: [m1, m2] }), act, pin, now).action, "activate");
    refused("approval_mismatch", () => verifyProductionApproval(files({ action: "activate", manifestDigests: null }), act, pin, now));
    refused("approval_mismatch", () => verifyProductionApproval(files({ action: "activate", manifestDigests: [m2, m1] }), act, pin, now));
    refused("approval_mismatch", () => verifyProductionApproval(files({ action: "activate", manifestDigests: [m1, m1] }), act, pin, now));
    refused("approval_mismatch", () => verifyProductionApproval(files({ action: "activate", manifestDigests: [m1, m2], attestsBackupReceipt: false }), act, pin, now));
    // TD-4 (07-B.1): a full store (MAX_MANIFESTS sorted digests) fits the signed approval; one more is refused.
    const full = Array.from({ length: MAX_MANIFESTS }, (_, i) => sha256(`full${i}`)).sort();
    assert.equal(verifyProductionApproval(files({ action: "activate", manifestDigests: full }), act, pin, now).manifestDigests?.length, MAX_MANIFESTS);
    refused("approval_invalid", () => verifyProductionApproval(files({ action: "activate", manifestDigests: [...full, sha256("over")].sort() }), act, pin, now));
    // The activation subject is the exact switch state: a read-only envelope is not an on envelope.
    const subjectOn = digestOf({ action: "activate", ...switchesFor("on") });
    const subjectRo = digestOf({ action: "activate", ...switchesFor("read-only") });
    assert.notEqual(subjectOn, subjectRo);
    assert.equal(verifyProductionApproval(files({ action: "activate", manifestDigests: [m1, m2], subjectSha256: subjectOn }), { ...act, subjectSha256: subjectOn }, pin, now).subjectSha256, subjectOn);
    refused("approval_mismatch", () => verifyProductionApproval(files({ action: "activate", manifestDigests: [m1, m2], subjectSha256: subjectRo }), { ...act, subjectSha256: subjectOn }, pin, now));
    // Time: expired, not yet valid, longer than 24 hours.
    refused("approval_expired", () => verifyProductionApproval(files({}), expect, pin, Date.parse("2026-01-02T00:00:00Z")));
    refused("approval_expired", () => verifyProductionApproval(files({}), expect, pin, Date.parse("2025-12-31T00:00:00Z")));
    refused("approval_invalid", () => verifyProductionApproval(files({ expiresAt: "2026-01-03T00:00:00Z" }), expect, pin, now));
    // Attestations.
    refused("approval_mismatch", () => verifyProductionApproval(files({ attestsBackupReceipt: false }), expect, pin, now));
    refused("approval_mismatch", () => verifyProductionApproval(files({ attestsNoFictionalContent: false }), expect, pin, now));
    refused("approval_mismatch", () => verifyProductionApproval(files({ actorUserId: null }), expect, pin, now));
    // A production approval is not a rehearsal approval.
    refused("approval_invalid", () => verifyApproval(files({}), { action: "publish", subjectSha256: subject, mediaManifestSha256: m2, operator: "op", databaseName: "teka_production" }, pin, now));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }

  // withProduction refuses before reading any secret or connecting when the environment is not exactly production-enabled.
  const never = () => {
    throw new Error("must not be reached");
  };
  const deps = { readSecret: never, connect: never as never, assertTarget: never as never };
  for (const bad of [{}, { ...good, TEKA_V2_RELEASE_PRODUCTION: undefined }, { ...good, TEKA_ENV: "test" }, { ...good, DATABASE_URL: "x" }]) {
    await assert.rejects(() => withProduction(bad, () => Promise.resolve(1), deps), (e: unknown) => e instanceof ReleaseRefused, "withProduction env gate");
  }
  // Settings (pinned DSN and Teka CA files) are read before any connection; absent or malformed ones refuse and connect never runs.
  await assert.rejects(
    () => withProduction(good, () => Promise.resolve(1), { readSecret: () => undefined, connect: never, assertTarget: never }),
    (e: unknown) => e instanceof ReleaseRefused && e.code === "production_target",
    "withProduction settings gate",
  );
}

/* ------------------------------------------------------------------ calendar + activation handoff (scripted fake client: no database, no network) */

type Reply = Record<string, unknown>[] | Error;
function fakeClient(handler: (sql: string) => Reply) {
  const log: string[] = [];
  const client = {
    query: (sql: string) => {
      log.push(sql.trim().split(/\s+/).slice(0, 3).join(" ").toLowerCase());
      const r = handler(sql);
      return r instanceof Error ? Promise.reject(r) : Promise.resolve({ rows: r, rowCount: r.length });
    },
    connect: () => {
      throw new Error("the draft operation must never connect");
    },
    end: () => {
      throw new Error("the draft operation must never end the client");
    },
  };
  return { c: client as unknown as pg.Client, log };
}

async function handoffChecks(): Promise<void> {
  const rejectsWith = async (code: string, fn: () => Promise<unknown>) =>
    assert.rejects(fn, (e: unknown) => (e instanceof ReleaseRefused || e instanceof V2ImportError) && e.code === code, code);
  const pkg = readFoundationsPackage();
  assert.match(packageDigest(pkg), /^[0-9a-f]{64}$/);
  const expect = { database: "teka_production", purpose: "canonical_production" as const };
  const role = (over: Record<string, unknown> = {}) => [{ cu: "teka_migrator", su: "teka_migrator", db: "teka_production", cls: "canonical_production", elevated: false, v2: true, ...over }];
  const draft = (over: Record<string, unknown> = {}, inTx = true) =>
    fakeClient((sql) => (/^\s*savepoint/i.test(sql) ? (inTx ? [] : new Error("no transaction")) : /^\s*release/i.test(sql) ? [] : /current_user/.test(sql) ? role(over) : /pg_advisory_xact_lock/.test(sql) ? [] : new Error("past the guards")));

  // Draft operation: every refusal happens before the advisory lock, a write, begin, commit or rollback.
  const cases: [string, ReturnType<typeof draft>, V2ImportPackage, string][] = [
    ["not in a transaction", draft({}, false), pkg, "connection_refused"],
    ["role", draft({ cu: "teka_app" }), pkg, "connection_refused"],
    ["session role", draft({ su: "someone" }), pkg, "connection_refused"],
    ["elevated", draft({ elevated: true }), pkg, "connection_refused"],
    ["unknown elevation", draft({ elevated: null }), pkg, "connection_refused"],
    ["database", draft({ db: "teka_test_x" }), pkg, "connection_refused"],
    ["rehearsal purpose", draft({ cls: "canonical_rehearsal" }), pkg, "connection_refused"],
    ["fixture purpose", draft({ cls: "fictional_fixture" }), pkg, "connection_refused"],
    ["no V2 schema", draft({ v2: false }), pkg, "connection_refused"],
    ["fixture kind", draft(), { ...pkg, kind: "fixture" }, "validation_failed"],
    ["lessons", draft(), { ...pkg, lessons: [{} as never] }, "validation_failed"],
    ["assignments", draft(), { ...pkg, assignments: [{} as never] }, "validation_failed"],
    ["media", draft(), { ...pkg, media: [{} as never] }, "validation_failed"],
  ];
  for (const [name, fake, p, code] of cases) {
    await rejectsWith(code, () => importFoundationsDraftInTransaction(fake.c, p, expect));
    assert.ok(!fake.log.some((l) => /advisory|insert|update|delete|begin|commit|rollback/.test(l)), `${name}: nothing past the guards`);
  }
  // A lesson-free package must still pass the same guards for the rehearsal purpose only when asked for it.
  const ok = draft();
  await rejectsWith("import_failed", () => importFoundationsDraftInTransaction(ok.c, pkg, expect)); // stops at the scripted "past the guards"
  assert.ok(ok.log.some((l) => l.includes("pg_advisory_xact_lock") || l.startsWith("select pg_advisory")), "lock taken after the guards");
  assert.ok(!ok.log.some((l) => /begin|commit|rollback/.test(l)), "never begins or ends a transaction");

  // Calendar: the signed subject must equal the package's own digest, before anything runs.
  const never = fakeClient(() => new Error("must not query"));
  await rejectsWith("approval_mismatch", () => calendarProduction(never.c, pkg, "e".repeat(64)));
  assert.equal(never.log.length, 0);

  // Switch state classification, ordering and ambiguity.
  for (const s of ["on", "read-only", "off"] as const) assert.equal(switchStateOf(switchesFor(s)), s);
  assert.equal(switchStateOf({ ...switchesFor("off"), familyRead: true }), null);
  assert.equal(switchStateOf({ ...switchesFor("on"), familyProgress: false }), null);
  refused("switch_state", () => assertSwitchTransition(null, "read-only"));
  refused("switch_state", () => assertSwitchTransition("off", "on"));
  assertSwitchTransition("off", "read-only");
  assertSwitchTransition("read-only", "on");
  assertSwitchTransition("on", "on");
  assertSwitchTransition("on", "read-only");

  // Activation: read-only phase first; every refusal leaves no write.
  const m1 = "1".repeat(64);
  const m2 = "2".repeat(64);
  const world = (over: Partial<Record<"pr" | "ew" | "fr" | "fp" | "tog1" | "tog2" | "households" | "calendars" | "total" | "good" | "manifests", unknown>> = {}) => {
    const w = { pr: true, ew: false, fr: true, fp: false, tog1: 1, tog2: 1, households: 2, calendars: 1, total: 3, good: 3, manifests: [m1, m2], ...over };
    return fakeClient((sql) => {
      if (/^\s*update/i.test(sql)) return [];
      if (sql.includes("from teka_v2.runtime_toggle")) return [{ n: w.tog1, pr: w.pr, ew: w.ew }];
      if (sql.includes("from teka_v2_release.runtime_toggle")) return [{ n: w.tog2, fr: w.fr, fp: w.fp }];
      if (sql.includes("pilot_household")) return [{ n: w.households }];
      if (sql.includes("calendar_profile_version")) return [{ n: w.calendars }];
      if (sql.includes("visible_edition")) return [{ total: w.total, good: w.good }];
      if (sql.includes("edition_approval")) return (w.manifests as string[]).map((sha) => ({ sha }));
      return new Error(`unscripted: ${sql.slice(0, 40)}`);
    });
  };
  const approved = { manifestDigests: [m1, m2] };
  const noStore = path.join(tmpdir(), "teka-release-selftest-absent-store");
  const refusals: [string, ReturnType<typeof world>, "on" | "read-only", string, typeof approved][] = [
    ["ambiguous state", world({ pr: false }), "read-only", "switch_state", approved],
    ["missing toggle row", world({ tog1: 0 }), "read-only", "switch_state", approved],
    ["off to on", world({ pr: false, fr: false }), "on", "switch_state", approved],
    ["no household", world({ households: 0 }), "read-only", "household_limit", approved],
    ["six households", world({ households: 6 }), "read-only", "household_limit", approved],
    ["no published calendar", world({ calendars: 0 }), "read-only", "calendar_state", approved],
    ["no visible edition", world({ total: 0, good: 0 }), "read-only", "route_refused", approved],
    ["unapproved or non-canonical visible edition", world({ good: 2 }), "read-only", "route_refused", approved],
    ["no recorded manifest", world({ manifests: [] }), "read-only", "manifest_candidates_exceeded", approved],
    ["manifest set differs (fewer)", world(), "read-only", "approval_mismatch", { manifestDigests: [m1] }],
    ["manifest set differs (more)", world({ manifests: [m1] }), "read-only", "approval_mismatch", approved],
    ["store absent", world(), "read-only", "manifest_store_unsafe", approved],
  ];
  for (const [name, fake, state, code, a] of refusals) {
    await rejectsWith(code, () => activateProduction(fake.c, state, a, noStore));
    assert.ok(!fake.log.some((l) => l.startsWith("update")), `${name}: no write after a refusal`);
  }
}

manifestStoreChecks()
  .then(productionChecks)
  .then(handoffChecks)
  .then(() => console.info("[v2-release selftest] calendar + activation handoff guards OK (offline, scripted client)"))
  .then(() => console.info("[v2-release selftest] production guards OK (offline)"))
  .then(
  () => console.info("[v2-release selftest] manifest store OK"),
  (e: unknown) => {
    console.error(e);
    process.exit(1);
  },
);

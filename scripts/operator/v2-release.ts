/**
 * tsx scripts/operator/v2-release.ts <calendar|publish|invite|revoke|switches> --operator "<who>" [options] [--execute]
 *
 *   calendar
 *   publish   --package <dir> --audio-gate <gate.json> --audio-state <acceptance-state.json> [--pins <ledger.json>] [--media-store <dir>]
 *   invite    --time-zone Africa/Kinshasa|Africa/Lubumbashi      (household id typed at the terminal)
 *   revoke                                                       (household id typed at the terminal)
 *   switches  --state on|read-only|off
 *   --execute needs --database <name>, and for calendar / publish / invite / switches on|read-only also
 *             --approval <file> --signature <file> --approver-key <public.pem>
 *
 * --media-store: the exact read-only local store the app serves release media from. Needed only once approvals with
 *             another manifest digest exist; every such manifest must still be present and verify there.
 *
 * --audio-gate / --audio-state (TD-72, required for publish, dry run included): the release audio gate output
 *             (audio_acceptance_gate.py, teka-v2-audio-gate/1) and the frozen acceptance state it names. Every edition must be
 *             an audio-eligible gate lesson whose audio equals the gate's list exactly (verifyAudioBinding); the signed
 *             publish envelope must carry `audioGateSha256` = the gate file's sha256 (printed by the dry run).
 *
 * Dry run by default: it validates offline, connects to NOTHING and prints the digests an approval must name.
 * Default: LOCAL REHEARSAL (docs/v2-phase05b/publishing.md). `--production` selects the separate production-compatible
 * path (all commands); --execute there needs TEKA_V2_RELEASE_PRODUCTION and the
 * owner-signed production envelope. Written and tested offline; never run against production by its authors.
 */
import { parseArgs } from "node:util";
import { importV2Package, packageDigest, readFoundationsPackage, V2ImportError } from "../../src/server/v2/application/importer";
import {
  APPROVER_KEY_ENV,
  activateProduction,
  assertExercise,
  assertProductionEnv,
  calendarProduction,
  digestOf,
  inviteHousehold,
  loadPackage,
  parseInvitation,
  PRODUCTION_APPROVER_KEY_ENV,
  productionRequested,
  publishCalendarRelease,
  publishProduction,
  publishPackage,
  ReleaseRefused,
  revokeHousehold,
  setSwitches,
  switchesFor,
  TIME_ZONES,
  verifyApproval,
  verifyManifestStore,
  verifyAudioBinding,
  verifyProductionApproval,
  withProduction,
  withRehearsal,
  type Action,
  type AudioBinding,
  type VerifiedApproval,
} from "../v2/release-lib";
import { PRODUCTION_DATABASE } from "../../src/server/config/production";
import { COMMON_MESSAGES, safeFailureLine, type FailureMessages } from "./safe-output";
import { askAll, InputCancelled } from "./tty";

const TAG = "v2-release";
const CODES = [
  "usage", "unsafe_path", "file_unreadable", "invalid_json", "fiction_refused", "package_invalid", "lesson_invalid", "manifest_invalid", "media_unresolved",
  "pins_invalid", "pin_mismatch", "pin_rewrite", "signature_invalid", "approver_key_unpinned", "approval_invalid", "approval_mismatch", "approval_expired",
  "audio_gate_invalid", "audio_gate_mismatch", "audio_not_eligible",
  "exercise_guard", "production_refused", "purpose_refused", "connection_refused", "permissions_unexpected", "calendar_state", "manifest_would_orphan", "manifest_store_unsafe", "manifest_store_writable", "manifest_store_entry", "manifest_candidates_exceeded",
  "production_not_enabled", "mode_conflict", "production_env", "production_target", "production_blocked",
  "route_refused", "invitation_invalid", "invitation_conflict", "household_limit", "switch_state", "confirmation_mismatch",
];
const MESSAGES: FailureMessages = {
  ...Object.fromEntries(CODES.map((c) => [c, "see docs/v2-phase05b/publishing.md, Refusals."])),
  ...COMMON_MESSAGES,
  tty_required: "--execute and household entry need an interactive terminal.",
  import_refused: "The V2 importer refused the foundations package or environment.",
};

const refusal = (e: unknown) => (e instanceof ReleaseRefused || e instanceof InputCancelled ? e.code : e instanceof V2ImportError ? "import_refused" : null);

const say = (v: unknown) => console.info(`[${TAG}] ${JSON.stringify(v)}`);

async function ask(text: string, hidden = false): Promise<string> {
  if (!process.stdin.isTTY || !process.stdout.isTTY) throw new ReleaseRefused("tty_required");
  const [answer = ""] = await askAll([{ text, hidden }]);
  return answer.trim();
}

async function main(): Promise<void> {
  const { values: v, positionals } = parseArgs({
    options: {
      operator: { type: "string" },
      package: { type: "string" },
      pins: { type: "string" },
      "media-store": { type: "string" },
      "audio-gate": { type: "string" },
      "audio-state": { type: "string" },
      "time-zone": { type: "string" },
      state: { type: "string" },
      database: { type: "string" },
      approval: { type: "string" },
      signature: { type: "string" },
      "approver-key": { type: "string" },
      execute: { type: "boolean", default: false },
      production: { type: "boolean", default: false },
    },
    strict: true,
    allowPositionals: true,
  });
  const [command, ...extra] = positionals;
  const operator = v.operator?.trim();
  if (!operator || extra.length > 0) throw new ReleaseRefused("usage");
  const execute = v.execute === true;
  if ((v["audio-gate"] !== undefined || v["audio-state"] !== undefined) && command !== "publish") throw new ReleaseRefused("usage", "--audio-gate / --audio-state are for publish only");
  if (v.production === true) return productionMain(command, operator, v, execute);
  // The rehearsal path never runs while the production opt-in variable exists: the two modes do not mix.
  if (execute && productionRequested(process.env)) throw new ReleaseRefused("mode_conflict", "production opt-in set without --production");
  if (v["media-store"] !== undefined && command !== "publish") throw new ReleaseRefused("usage", "--media-store is for publish only");

  /** --execute: local guard, named database, typed confirmation. */
  const confirm = async (): Promise<string> => {
    const target = assertExercise(process.env);
    if (v.database !== target.database) throw new ReleaseRefused("confirmation_mismatch", "--database");
    const phrase = `${command} ${target.database}`;
    if ((await ask(`Type "${phrase}" to continue: `)) !== phrase) throw new ReleaseRefused("confirmation_mismatch");
    return target.database;
  };
  /** The approval is verified before the confirmation and before any connection. */
  const approved = async (action: Action, subjectSha256: string, mediaManifestSha256: string | null = null, audioGateSha256: string | null = null): Promise<VerifiedApproval> => {
    if (!v.approval || !v.signature || !v["approver-key"]) throw new ReleaseRefused("usage", "--approval, --signature and --approver-key are required");
    const a = verifyApproval(
      { approval: v.approval, signature: v.signature, key: v["approver-key"] },
      { action, subjectSha256, mediaManifestSha256, operator, databaseName: assertExercise(process.env).database, audioGateSha256 },
      process.env[APPROVER_KEY_ENV],
    );
    await confirm();
    return a;
  };
  const preview = (action: string, extraFields: Record<string, unknown>) => say({ dryRun: true, action, operator, ...extraFields });

  switch (command) {
    case "calendar": {
      const pkg = readFoundationsPackage();
      const subject = packageDigest(pkg);
      if (!execute) return preview("calendar", { subjectSha256: subject, releaseId: pkg.release.releaseId });
      await approved("calendar", subject);
      // Purpose, role and permissions are checked before the importer writes anything.
      await withRehearsal(process.env, () => Promise.resolve());
      // The importer keeps its own gate (test/ci, TEKA_V2_FOUNDATION=fixture, disposable name) and commits a DRAFT.
      const imported = await importV2Package(process.env.DATABASE_MIGRATOR_URL!, pkg);
      const status = await withRehearsal(process.env, (c) => publishCalendarRelease(c, imported.releaseId, subject));
      return say({ action: "calendar", releaseId: imported.releaseId, imported: imported.status, publication: status });
    }
    case "publish": {
      if (!v.package) throw new ReleaseRefused("usage", "--package");
      const pkg = await loadPackage(v.package, v.pins);
      const audio = audioBinding(pkg, v);
      const digests = { subjectSha256: pkg.packageSha256, mediaManifestSha256: pkg.mediaManifestSha256, audioGateSha256: audio.gateSha256 };
      const store = v["media-store"];
      // Offline pre-check of the new manifest only; earlier approvals live in the database, which a dry run never opens.
      if (store) await verifyManifestStore(store, [pkg.mediaManifestSha256]);
      if (!execute) return preview("publish", { ...digests, editions: pkg.editions.length, appendedPins: pkg.appended, mediaStore: store ? "new_manifest_verified" : "not_supplied", audio: audioSummary(audio) });
      const a = await approved("publish", pkg.packageSha256, pkg.mediaManifestSha256, audio.gateSha256);
      const results = await withRehearsal(process.env, (c) => publishPackage(c, pkg, a, store, audio));
      return say({ action: "publish", ...digests, results, appendedPins: pkg.appended });
    }
    case "invite":
    case "revoke": {
      const zone = command === "invite" ? v["time-zone"] : TIME_ZONES[0];
      if (!zone) throw new ReleaseRefused("usage", "--time-zone");
      // The household id is typed (hidden), never an argument, and never printed.
      const i = parseInvitation(await ask("Household id (hidden): ", true), zone);
      if (command === "revoke") {
        if (!execute) return preview("revoke", {});
        await confirm();
        return say({ action: "revoke", status: await withRehearsal(process.env, (c) => revokeHousehold(c, i.householdId)) });
      }
      const subject = digestOf({ action: "invite", ...i });
      if (!execute) return preview("invite", { subjectSha256: subject });
      await approved("invite", subject);
      return say({ action: "invite", status: await withRehearsal(process.env, (c) => inviteHousehold(c, i)) });
    }
    case "switches": {
      const state = v.state;
      if (state !== "on" && state !== "read-only" && state !== "off") throw new ReleaseRefused("usage", "--state");
      const switches = switchesFor(state);
      const subject = digestOf({ action: "activate", ...switches });
      if (!execute) return preview("switches", { state, switches, subjectSha256: state === "off" ? null : subject });
      // Closing needs no approval: the off switch must always be available to the operator.
      if (state === "off") await confirm();
      else await approved("activate", subject);
      await withRehearsal(process.env, (c) => setSwitches(c, switches));
      return say({ action: "switches", state, switches });
    }
    default:
      throw new ReleaseRefused("usage");
  }
}

/** TD-72: the gate and the acceptance state are required for every publish (dry run included); verified offline. */
function audioBinding(pkg: Awaited<ReturnType<typeof loadPackage>>, v: Opts): AudioBinding {
  if (!v["audio-gate"] || !v["audio-state"]) throw new ReleaseRefused("usage", "--audio-gate and --audio-state are required for publish (TD-72)");
  return verifyAudioBinding(pkg, { gate: v["audio-gate"], state: v["audio-state"] });
}
const audioSummary = (a: AudioBinding) => ({ gateSha256: a.gateSha256, acceptanceStateSha256: a.acceptanceStateSha256, policy: a.policy, editions: a.editions.length, audioFiles: a.editions.reduce((n, e) => n + e.audioFiles, 0) });

type Opts = { "audio-gate"?: string; "audio-state"?: string; package?: string; pins?: string; "media-store"?: string; "time-zone"?: string; state?: string; database?: string; approval?: string; signature?: string; "approver-key"?: string };

/**
 * PRODUCTION-COMPATIBLE path (docs/v2-phase05b/publishing.md, "Production operator path"). Written and tested offline only;
 * never run against a production service by its authors. switches --state off needs no envelope; calendar (draft import +
 * publication in ONE guarded transaction) and switches on / read-only each need their own signed envelope. A dry run is
 * offline and reads no secret.
 */
async function productionMain(command: string | undefined, operator: string, v: Opts, execute: boolean): Promise<void> {
  const allowed = command === "publish" || command === "invite" || command === "revoke" || command === "calendar" || command === "switches";
  if (!allowed) throw new ReleaseRefused("usage");
  if (command === "switches" && v.state !== "on" && v.state !== "read-only" && v.state !== "off") throw new ReleaseRefused("usage", "--state");
  if (v["media-store"] !== undefined && command !== "publish" && !(command === "switches" && v.state !== "off")) throw new ReleaseRefused("usage", "--media-store is for publish and switches on|read-only only");
  const preview = (extra: Record<string, unknown>) =>
    say({ dryRun: true, production: true, action: command, operator, databaseName: PRODUCTION_DATABASE.database, purpose: "canonical_production", ...extra });
  const approve = (action: "publish" | "invite" | "calendar" | "activate", subjectSha256: string, newManifestSha256: string | null, audioGateSha256: string | null = null) => {
    if (!v.approval || !v.signature || !v["approver-key"]) throw new ReleaseRefused("usage", "--approval, --signature and --approver-key are required");
    return verifyProductionApproval(
      { approval: v.approval, signature: v.signature, key: v["approver-key"] },
      { action, subjectSha256, newManifestSha256, operator, clusterSystemIdentifier: process.env.TEKA_EXPECTED_SYSTEM_IDENTIFIER ?? "", audioGateSha256 },
      process.env[PRODUCTION_APPROVER_KEY_ENV],
    );
  };
  /** After the approval, before any secret is read: the exact database and the ordinary typed confirmation. */
  const confirmProduction = async (): Promise<void> => {
    if (v.database !== PRODUCTION_DATABASE.database) throw new ReleaseRefused("confirmation_mismatch", "--database");
    const phrase = `${command} ${PRODUCTION_DATABASE.database}`;
    if ((await ask(`PRODUCTION. Type "${phrase}" to continue: `)) !== phrase) throw new ReleaseRefused("confirmation_mismatch");
  };

  if (command === "calendar") {
    // The signed subject is the foundations package digest; import (draft) and publication share one guarded transaction.
    const pkg = readFoundationsPackage();
    const subject = packageDigest(pkg);
    if (!execute) return preview({ subjectSha256: subject, releaseId: pkg.release.releaseId });
    assertProductionEnv(process.env);
    approve("calendar", subject, null);
    await confirmProduction();
    return say({ action: "calendar", production: true, ...(await withProduction(process.env, (c) => calendarProduction(c, pkg, subject))) });
  }
  if (command === "switches" && v.state !== "off") {
    const state = v.state as "on" | "read-only";
    const switches = switchesFor(state);
    const subject = digestOf({ action: "activate", ...switches });
    const store = v["media-store"];
    if (!store) throw new ReleaseRefused("usage", "--media-store is required to activate in production");
    // A dry run opens nothing; the exact recorded set and the store are verified inside the transaction.
    if (!execute) return preview({ state, switches, subjectSha256: subject, manifestDigestsNote: "the approval names the exact sorted list of manifests recorded in the database; fixed at execute" });
    assertProductionEnv(process.env);
    const a = approve("activate", subject, null);
    await confirmProduction();
    const result = await withProduction(process.env, (c) => activateProduction(c, state, a, store));
    return say({ action: "switches", production: true, ...result });
  }
  if (command === "publish") {
    if (!v.package) throw new ReleaseRefused("usage", "--package");
    const store = v["media-store"];
    if (!store) throw new ReleaseRefused("usage", "--media-store is required in production");
    const pkg = await loadPackage(v.package, v.pins);
    const audio = audioBinding(pkg, v);
    await verifyManifestStore(store, [pkg.mediaManifestSha256]);
    const digests = { subjectSha256: pkg.packageSha256, newManifestSha256: pkg.mediaManifestSha256, audioGateSha256: audio.gateSha256 };
    if (!execute) return preview({ ...digests, editions: pkg.editions.length, appendedPins: pkg.appended, audio: audioSummary(audio), manifestDigestsNote: "the full sorted list (recorded + new) is fixed against the database at execute" });
    assertProductionEnv(process.env);
    const a = approve("publish", pkg.packageSha256, pkg.mediaManifestSha256, audio.gateSha256);
    await confirmProduction();
    const results = await withProduction(process.env, (c) => publishProduction(c, pkg, a, store, audio));
    return say({ action: "publish", production: true, ...digests, results, appendedPins: pkg.appended });
  }
  if (command === "invite" || command === "revoke") {
    const zone = command === "invite" ? v["time-zone"] : TIME_ZONES[0];
    if (!zone) throw new ReleaseRefused("usage", "--time-zone");
    const i = parseInvitation(await ask("Household id (hidden): ", true), zone);
    if (command === "revoke") {
      if (!execute) return preview({});
      assertProductionEnv(process.env);
      await confirmProduction();
      return say({ action: "revoke", production: true, status: await withProduction(process.env, (c) => revokeHousehold(c, i.householdId)) });
    }
    const subject = digestOf({ action: "invite", ...i });
    if (!execute) return preview({ subjectSha256: subject });
    assertProductionEnv(process.env);
    approve("invite", subject, null);
    await confirmProduction();
    return say({ action: "invite", production: true, status: await withProduction(process.env, (c) => inviteHousehold(c, i)) });
  }
  // switches --state off: the stop switch needs no approval (it must always be available) but every other guard.
  const switches = switchesFor("off");
  if (!execute) return preview({ state: "off", switches });
  assertProductionEnv(process.env);
  await confirmProduction();
  await withProduction(process.env, (c) => setSwitches(c, switches));
  return say({ action: "switches", production: true, state: "off", switches });
}

main().catch((e: unknown) => {
  console.error(safeFailureLine(TAG, e, refusal, MESSAGES));
  // Our own refusal details are record keys and check names only.
  if (e instanceof ReleaseRefused && e.detail) console.error(`[${TAG}] detail: ${e.detail}`);
  process.exit(2);
});

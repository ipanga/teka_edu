/**
 * TEKA-V2-P07B B2 CLI: production lesson-package builder (OFFLINE). docs/v2-phase07b/ops/PACKAGE-BUILDER.md.
 *
 *   tsx scripts/v2/package-builder/cli.ts build   --month <september|october|november|december|january> --rev <commit>
 *                                                 --media-root <abs month root> --out <abs new dir>
 *                                                 [--ledger <abs pins.json>]
 *                                                 (--prior-store <abs store>… | --prior-manifest <abs manifest.json>… | --first-release)
 *                                                 [--release-manifest <abs release-manifest.json>…]
 *                                                 [--unpublished-release <release-manifest sha256>…] [--new-key <lessonKey>…]
 *                                                 [--allow-dirty-builder] [--baseline-edition 2 | --baseline-edition <n>=3.. --baseline-key <key>…]
 *   tsx scripts/v2/package-builder/cli.ts build-pilot --rev <commit> --pilot-manifest <abs> --sources <abs overrides.txt>…
 *                                                 --audio-gate <abs gate.json> --audio-state <abs acceptance-state.json>
 *                                                 --media-root <abs base root> --out <abs new dir> --freeze-sums <abs FREEZE.SHA256SUMS> [--min-audio-policy 2.6]
 *                                                 [--only <slot>…] [--ledger <abs pins.json>]
 *                                                 (--prior-store <abs store>… | --first-release) [--new-key <key>…]
 *                                                 [--unpublished-release <sha256>…] [--allow-dirty-builder]
 *   tsx scripts/v2/package-builder/cli.ts verify  --package <abs dir> [--ledger <abs pins.json>]
 *   tsx scripts/v2/package-builder/cli.ts install --package <abs dir> --store <abs release store>
 *   tsx scripts/v2/package-builder/cli.ts ledger  --package <abs dir> [--ledger <abs pins.json>] --out <abs new pins.json>
 *
 * build:   exports content/v2 and the month's docs inputs of <commit> (git archive) to a private temporary directory,
 *          validates, pins, assembles and self-verifies (lib.ts); writes only <out> (must not exist). Never reads the
 *          working tree's content, so uncommitted edits cannot leak into a package. The builder CODE runs from this
 *          checkout: its HEAD is recorded (inputs.builder.commit) and a checkout with local changes is refused unless
 *          --allow-dirty-builder (then recorded as inputs.builder.dirty=true; never for a production package).
 *          Earlier release manifests (--prior-store/--prior-manifest) are required, or an explicit --first-release.
 *          Without --first-release a --ledger is required too (ledger_required, review m-5) that holds this month's
 *          pilot.<month>.* keys (ledger_month_missing) and, for September, the 3 baseline keys (baseline_ledger_missing).
 *          Phase 07-D (TD-31/TD-23, review MINOR-6/8): without --first-release, at least one --prior-store is required
 *          (prior_store_required; --prior-manifest alone is refused). The store's installed release manifests
 *          (release-<sha256>.json, written by install) plus any --release-manifest (packages installed before Phase 07-D)
 *          are the history: every release-schema media manifest must belong to one (release_manifest_missing), and the
 *          ledger must contain every edition they appended with the same pin (ledger_stale): an older ledger is
 *          refused. An installed package that was never published is declared by its release-manifest digest
 *          (--unpublished-release). Every lesson key of the month must already be in the ledger unless named by
 *          --new-key (ledger_partial). All three are recorded in inputs.history. An ordinary September build never
 *          changes a 2026-09-03 baseline (baseline_edition_changed).
 *          --baseline-edition 2 (September only, Phase 07-C): the 2026-09-03 baseline edition 2 as a correction package
 *          (exactly 3 editions superseding edition 1, resume allowed); needs a ledger holding edition 1, never --first-release.
 *          --baseline-edition <n>=3.. --baseline-key <key>… (Phase 07-D.1): edition n (content/v2/pilot/<file>-edition-<n>.json)
 *          of exactly the named baselines, each at ledger edition n-1, as corrections (resume closed); declared in
 *          inputs.baselineCorrections, from which later ordinary builds derive the edition (PACKAGE-BUILDER.md 0f).
 * build-pilot (Phase 09-A.2, pilot-release.ts): the same package format for a SUBSET of the September pilot: only the
 *          lessons the frozen audio gate marks audioEligible (narrowed by --only; a non-eligible --only slot is refused),
 *          each from the approved document the --sources lines name, read from <commit> and byte-bound to the frozen
 *          pilot manifest; gate, state, manifest and media digests recorded in inputs.pilotRelease. Same history rules.
 * verify:  release-lib loadPackage + every file hash of release-manifest.json (+ ledger append-only check).
 * install: copies manifest.json + media files into <store>/<mediaManifestSha256>/ (exclusive create, then read-only
 *          0444/0555), re-verified. An existing identical entry is accepted unchanged; a different one is refused.
 *          Then copies release-manifest.json to <store>/release-<its sha256>.json (0444; an existing one is re-hashed and
 *          kept): the release history every later build reads from the store (Phase 07-D).
 *          This is the append-only store layout the app serves (TEKA_V2_RELEASE_MEDIA_ROOT). Local stores only.
 * ledger:  previous ledger + the pins the package appends (lessonKey, versionNo, contentPin), written exclusively;
 *          only after the package was really published (operator receipt) should it become the next build's ledger.
 *
 * Output: one JSON line; refusals print a code (and keys/ids only). Exit 0 ok, 1 refused, 2 usage or unexpected error.
 */
import { execFileSync } from "node:child_process";
import { chmodSync, constants as FSC, copyFileSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { appendedPins, loadPackage } from "../release-lib";
import { placeholderLesson, SYNTHETIC_KEY_PREFIX, SYNTHETIC_MONTH, writeFictionalRoot } from "./synthetic";
import { assemblePackage, calendarFacts, firstReleaseConflicts, loadSourceMedia, writePackage, type ReleaseInputs } from "./lib";
import { BuildRefused, buildMonth, releaseFileName, releaseManifestFrom, releasesOfStore, uniqueReleases, builderProvenance, exitCodeFor, gitArgs, gitExportGuard, ledgerText, monthSpec, parseLedger, priorManifestFrom, priorManifestsOfStore, sha256, verifyPackage, type PriorManifest, type ReleaseHistoryEntry } from "./lib";
import { REPO_ROOT } from "../month";
import { buildPilotRelease, mergeSources, parseSourceOverrides } from "./pilot-release";

type Args = Record<string, string[]>;
const MULTI = new Set(["--prior-store", "--prior-manifest", "--release-manifest", "--unpublished-release", "--new-key", "--baseline-key", "--sources", "--only"]);
const FLAGS = new Set(["--first-release", "--allow-dirty-builder"]);

function parseArgs(argv: readonly string[], allowed: readonly string[]): Args {
  const o: Args = {};
  for (let i = 0; i < argv.length; i += 2) {
    const k = argv[i]!;
    if (FLAGS.has(k)) {
      if (!allowed.includes(k) || o[k]) throw new BuildRefused("usage", k);
      o[k] = ["true"];
      i -= 1;
      continue;
    }
    const v = argv[i + 1];
    if (!allowed.includes(k) || v === undefined || (o[k] && !MULTI.has(k))) throw new BuildRefused("usage", k.slice(0, 30));
    if (!path.isAbsolute(v) && !["--month", "--rev", "--days", "--baseline-edition", "--baseline-key", "--unpublished-release", "--new-key", "--only", "--min-audio-policy"].includes(k)) throw new BuildRefused("usage", `${k} must be absolute`);
    (o[k] ??= []).push(v);
  }
  return o;
}
const one = (a: Args, k: string): string => {
  const v = a[k]?.[0];
  if (v === undefined) throw new BuildRefused("usage", `${k} required`);
  return v;
};

function git(args: string[]): string {
  return execFileSync("git", gitArgs(REPO_ROOT, args), { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 }).trim();
}

/** content/v2 + the month's docs inputs (coverage, illustration library; September: its coverage) of <commit>, extracted into a private temp dir. */
function exportRevision(rev: string, monthName: string): { root: string; commit: string; tree: string | null; cleanup: () => void } {
  if (!/^[0-9a-f]{7,40}$/.test(rev)) throw new BuildRefused("usage", "--rev must be a commit id");
  let commit: string;
  try {
    commit = git(["rev-parse", "--verify", `${rev}^{commit}`]);
  } catch {
    throw new BuildRefused("rev_unknown");
  }
  const cfg = monthSpec(monthName);
  gitExportGuard(REPO_ROOT);
  const root = mkdtempSync(path.join(tmpdir(), "teka-p07b-export-"));
  const cleanup = () => rmSync(root, { recursive: true, force: true });
  try {
    const tar = execFileSync("git", gitArgs(REPO_ROOT, ["archive", "--format=tar", commit, "--", ...cfg.exportPaths]), { maxBuffer: 256 * 1024 * 1024 });
    execFileSync("tar", ["-x", "-f", "-", "-C", root], { input: tar });
  } catch {
    cleanup();
    throw new BuildRefused("export_failed", "content/v2, coverage or library missing at this commit");
  }
  let tree: string | null;
  try {
    tree = git(["rev-parse", `${commit}:${cfg.dir}`]);
  } catch {
    tree = null;
  }
  return { root, commit, tree, cleanup };
}

/** content/v2 + the named repo files of <commit>, extracted into a private temp dir (pilot-subset builds). */
function exportPaths(rev: string, paths: readonly string[]): { root: string; commit: string; cleanup: () => void } {
  if (!/^[0-9a-f]{7,40}$/.test(rev)) throw new BuildRefused("usage", "--rev must be a commit id");
  let commit: string;
  try {
    commit = git(["rev-parse", "--verify", `${rev}^{commit}`]);
  } catch {
    throw new BuildRefused("rev_unknown");
  }
  gitExportGuard(REPO_ROOT);
  const root = mkdtempSync(path.join(tmpdir(), "teka-p09a2-export-"));
  const cleanup = () => rmSync(root, { recursive: true, force: true });
  try {
    const present = new Set(git(["ls-tree", "-r", "--name-only", commit, "--", ...paths]).split("\n").filter(Boolean));
    const tar = execFileSync("git", gitArgs(REPO_ROOT, ["archive", "--format=tar", commit, "--", "content/v2", ...paths.filter((p) => present.has(p))]), { maxBuffer: 256 * 1024 * 1024 });
    execFileSync("tar", ["-x", "-f", "-", "-C", root], { input: tar });
  } catch {
    cleanup();
    throw new BuildRefused("export_failed", "content/v2 missing at this commit");
  }
  return { root, commit, cleanup };
}

async function buildPilot(argv: readonly string[]) {
  const a = parseArgs(argv, ["--rev", "--pilot-manifest", "--sources", "--audio-gate", "--audio-state", "--media-root", "--out", "--freeze-sums", "--only", "--ledger", "--prior-store", "--first-release", "--new-key", "--unpublished-release", "--allow-dirty-builder", "--min-audio-policy"]);
  if (!a["--sources"]) throw new BuildRefused("usage", "--sources required");
  // REVIEW-FINAL-09A2 MINOR 4: the freeze binding is not optional on the command line (gate, state and manifest must be
  // listed by the FREEZE.SHA256SUMS of their folder).
  const freezeSums = one(a, "--freeze-sums");
  const builder = builderProvenance(REPO_ROOT, Boolean(a["--allow-dirty-builder"]));
  const ledger = readLedger(a["--ledger"]?.[0]);
  const prior = (a["--prior-store"] ?? []).flatMap((s) => priorManifestsOfStore(s));
  if (!a["--first-release"] && !a["--prior-store"]) throw new BuildRefused("prior_store_required", "--prior-store <abs release store>, or --first-release");
  const releases = uniqueReleases((a["--prior-store"] ?? []).flatMap((s) => releasesOfStore(s)));
  const sourceFiles = a["--sources"];
  const paths = [...mergeSources(sourceFiles.map((f) => parseSourceOverrides(readFileSync(f, "utf8")))).values()];
  const exp = exportPaths(one(a, "--rev"), [...new Set(paths)].sort());
  try {
    const r = await buildPilotRelease({
      exportRoot: exp.root,
      contentCommit: exp.commit,
      pilotManifest: one(a, "--pilot-manifest"),
      sourceFiles,
      audio: { gate: one(a, "--audio-gate"), state: one(a, "--audio-state") },
      freezeSums,
      minAudioPolicy: a["--min-audio-policy"]?.[0],
      only: a["--only"] ?? [],
      mediaRoot: one(a, "--media-root"),
      ledger: ledger.pins,
      ledgerSha256: ledger.sha,
      prior,
      releases,
      unpublishedReleases: a["--unpublished-release"] ?? [],
      newKeys: a["--new-key"] ?? [],
      firstRelease: Boolean(a["--first-release"]),
      builder,
      out: one(a, "--out"),
    });
    return { cmd: "build-pilot", ok: true, contentCommit: exp.commit, builderCommit: builder.commit, builderDirty: builder.dirty, firstRelease: Boolean(a["--first-release"]), ...r };
  } finally {
    exp.cleanup();
  }
}

function readLedger(file: string | undefined) {
  if (!file) return { pins: [], sha: null as string | null };
  const bytes = readFileSync(file);
  return { pins: parseLedger(bytes.toString("utf8")), sha: sha256(bytes) };
}

/**
 * Review 2026-12-09 finding 2: baseline-edition declarations are trusted only from the digest-named release files of
 * a --prior-store (written by install). A --release-manifest (legacy, any path) never declares a baseline edition.
 */
function withoutDeclarations(r: ReleaseHistoryEntry): ReleaseHistoryEntry {
  const { baselineCorrections: _ignored, ...rest } = r;
  return rest;
}

async function build(argv: readonly string[]) {
  const a = parseArgs(argv, ["--month", "--rev", "--media-root", "--out", "--ledger", "--prior-store", "--prior-manifest", "--first-release", "--allow-dirty-builder", "--baseline-edition", "--baseline-key", "--release-manifest", "--unpublished-release", "--new-key"]);
  const monthName = one(a, "--month");
  const be = a["--baseline-edition"]?.[0];
  if (be !== undefined && !/^[1-9][0-9]{0,2}$/.test(be)) throw new BuildRefused("usage", "--baseline-edition <n>");
  const baselineEdition = be === undefined ? undefined : Number(be);
  const baselineKeys = a["--baseline-key"] ?? [];
  const builder = builderProvenance(REPO_ROOT, Boolean(a["--allow-dirty-builder"]));
  const ledger = readLedger(a["--ledger"]?.[0]);
  const prior: PriorManifest[] = [...(a["--prior-store"] ?? []).flatMap((s) => priorManifestsOfStore(s)), ...(a["--prior-manifest"] ?? []).map((f) => priorManifestFrom(readFileSync(f)))];
  // Review MINOR-6/8: an official correction build reads its history from the append-only store, never from a
  // hand-picked subset of manifests.
  if (!a["--first-release"] && !a["--prior-store"]) throw new BuildRefused("prior_store_required", "--prior-store <abs release store> (its release-<sha256>.json files are the release history), or --first-release");
  const releases = uniqueReleases([...(a["--prior-store"] ?? []).flatMap((s) => releasesOfStore(s)), ...(a["--release-manifest"] ?? []).map((f) => withoutDeclarations(releaseManifestFrom(readFileSync(f))))]);
  const exp = exportRevision(one(a, "--rev"), monthName);
  try {
    const r = await buildMonth({
      releases,
      unpublishedReleases: a["--unpublished-release"] ?? [],
      newKeys: a["--new-key"] ?? [],
      monthName,
      exportRoot: exp.root,
      contentCommit: exp.commit,
      contentTree: exp.tree,
      mediaRoot: one(a, "--media-root"),
      ledger: ledger.pins,
      ledgerSha256: ledger.sha,
      prior,
      firstRelease: Boolean(a["--first-release"]),
      builder,
      out: one(a, "--out"),
      ...(baselineEdition !== undefined ? { baselineEdition } : {}),
      ...(baselineKeys.length > 0 ? { baselineKeys } : {}),
    });
    return { cmd: "build", ok: true, month: monthName, contentCommit: exp.commit, builderCommit: builder.commit, builderDirty: builder.dirty, priorManifests: prior.length, firstRelease: Boolean(a["--first-release"]), baselineEdition: baselineEdition ?? null, declaredBaselineKeys: baselineKeys, releaseManifests: releases.length, declaredNewKeys: a["--new-key"] ?? [], declaredUnpublishedReleases: a["--unpublished-release"] ?? [], ...r };
  } finally {
    exp.cleanup();
  }
}

/**
 * TEST FIXTURE ONLY: a fictional « future » (2027-02) package through the builder's own assemble/write path, to prove
 * forward compatibility of the release path. Placeholder texts and bytes only (synthetic.ts); never real content.
 */
async function syntheticFuture(argv: readonly string[]) {
  const a = parseArgs(argv, ["--media-root-out", "--out", "--ledger", "--prior-store", "--first-release", "--allow-dirty-builder", "--days"]);
  const builder = builderProvenance(REPO_ROOT, Boolean(a["--allow-dirty-builder"]));
  const ledger = readLedger(a["--ledger"]?.[0]);
  const prior = (a["--prior-store"] ?? []).flatMap((s) => priorManifestsOfStore(s));
  const firstRelease = Boolean(a["--first-release"]);
  if (prior.length === 0 && !firstRelease) throw new BuildRefused("prior_required");
  if (prior.length > 0 && firstRelease) throw new BuildRefused("first_release_conflict");
  const days = Number(a["--days"]?.[0] ?? "4");
  if (!Number.isInteger(days) || days < 1 || days > 20) throw new BuildRefused("usage", "--days 1..20");
  const calendar = calendarFacts(REPO_ROOT);
  const dates: string[] = [];
  for (let d = 1; d <= 28 && dates.length < days; d++) {
    const date = `${SYNTHETIC_MONTH}-${String(d).padStart(2, "0")}`;
    if (calendar.eligible(date)) dates.push(date);
  }
  const lessons = dates.map((_, i) => placeholderLesson(i + 1));
  const root = one(a, "--media-root-out");
  writeFictionalRoot(root, lessons);
  const source = await loadSourceMedia(root);
  const candidates = dates.map((date, i) => ({ slot: `${date}/PS`, date, grade: "PS", lessonId: `LSN2-PS-${8901 + i}`, content: lessons[i]! }));
  if (firstRelease && firstReleaseConflicts(candidates.map((c) => `${SYNTHETIC_KEY_PREFIX}.${c.lessonId}`), ledger.pins).length > 0) throw new BuildRefused("first_release_conflict", "ledger");
  const assembled = await assemblePackage({ month: SYNTHETIC_MONTH, keyPrefix: SYNTHETIC_KEY_PREFIX, candidates, source, calendar, ledger: ledger.pins, prior });
  const inputs: ReleaseInputs = {
    month: SYNTHETIC_MONTH,
    monthName: "synthetic-future",
    contentCommit: "synthetic-test-fixture",
    contentTree: null,
    mediaRootManifestSha256: sha256(source.manifestBytes),
    foundationsSha256: calendar.foundationsSha256,
    ledgerSha256: ledger.sha,
    priorManifests: [...new Set(prior.map((p) => p.sha256))].sort(),
    firstRelease,
    builder,
    monthValidator: { ok: true, rows: candidates.length, authoredValid: candidates.length },
  };
  const written = await writePackage(one(a, "--out"), assembled, inputs, ledger.pins);
  return { cmd: "synthetic-future", ok: true, fixture: "fictional placeholder content only", dates, ...written, editions: assembled.editions.length, unchanged: assembled.unchanged.length };
}

async function verify(argv: readonly string[]) {
  const a = parseArgs(argv, ["--package", "--ledger"]);
  const ledger = readLedger(a["--ledger"]?.[0]);
  const dir = one(a, "--package");
  const v = await verifyPackage(dir, ledger.pins);
  return { cmd: "verify", ok: true, ...v, releaseManifestSha256: sha256(readFileSync(path.join(dir, "release-manifest.json"))) };
}

/** Append-only install of one package's media into a release store directory. */
async function install(argv: readonly string[]) {
  const a = parseArgs(argv, ["--package", "--store"]);
  const dir = one(a, "--package");
  const v = await verifyPackage(dir);
  const store = realpathSync(one(a, "--store"));
  const names = ["manifest.json", ...readdirSync(dir).filter((n) => /^[0-9a-f]{64}\.(png|webp|mp3|ogg|wav)$/.test(n)).sort()];
  const entry = path.join(store, v.mediaManifestSha256);
  const same = () => {
    const have = readdirSync(entry).sort();
    if (have.join("\n") !== [...names].sort().join("\n")) return false;
    // a symlink (or anything but a regular file) inside an entry is never accepted as "the same bytes" (review NOTE)
    if (!have.every((n) => lstatSync(path.join(entry, n)).isFile())) throw new BuildRefused("store_entry_conflict", "an entry holds a symlink or a non-regular file");
    return names.every((n) => sha256(readFileSync(path.join(entry, n))) === sha256(readFileSync(path.join(dir, n))));
  };
  try {
    if (!lstatSync(entry).isDirectory()) throw new BuildRefused("store_entry_conflict");
    if (!same()) throw new BuildRefused("store_entry_conflict", "an entry with this digest exists with other bytes: never overwrite (MH-2)");
    return { cmd: "install", ok: true, status: "unchanged", mediaManifestSha256: v.mediaManifestSha256, files: names.length, release: installRelease(dir, store) };
  } catch (e) {
    if (e instanceof BuildRefused) throw e;
    if ((e as NodeJS.ErrnoException).code !== "ENOENT") throw new BuildRefused("store_unusable");
  }
  const partial = path.join(store, `.partial-${v.mediaManifestSha256}-${process.pid}`);
  mkdirSync(partial, { mode: 0o755 });
  try {
    for (const n of names) {
      copyFileSync(path.join(dir, n), path.join(partial, n), FSC.COPYFILE_EXCL | FSC.COPYFILE_FICLONE);
      chmodSync(path.join(partial, n), 0o444);
    }
    if (sha256(readFileSync(path.join(partial, "manifest.json"))) !== v.mediaManifestSha256) throw new BuildRefused("store_copy_mismatch");
    for (const n of names.slice(1)) if (sha256(readFileSync(path.join(partial, n))) !== n.slice(0, 64)) throw new BuildRefused("store_copy_mismatch", n.slice(0, 12));
    chmodSync(partial, 0o555);
    renameSync(partial, entry);
  } catch (e) {
    try {
      chmodSync(partial, 0o755);
    } catch {
      /* already gone */
    }
    rmSync(partial, { recursive: true, force: true });
    throw e;
  }
  return { cmd: "install", ok: true, status: "installed", mediaManifestSha256: v.mediaManifestSha256, files: names.length, release: installRelease(dir, store) };
}

/**
 * Phase 07-D (review MINOR-6/8): the package's release-manifest.json goes into the store as release-<sha256>.json,
 * written exclusively through a partial file and made read-only. An existing file of that name is re-hashed and kept
 * (same digest = same bytes); any other bytes are refused. Two packages sharing one media manifest leave two files.
 */
function installRelease(dir: string, store: string): { releaseManifestSha256: string; status: "installed" | "unchanged" } {
  const bytes = readFileSync(path.join(dir, "release-manifest.json"));
  const digest = sha256(bytes);
  const target = path.join(store, releaseFileName(digest));
  try {
    const st = lstatSync(target);
    if (!st.isFile() || sha256(readFileSync(target)) !== digest) throw new BuildRefused("store_entry_conflict", `${releaseFileName(digest).slice(0, 20)}: other bytes`);
    return { releaseManifestSha256: digest, status: "unchanged" };
  } catch (e) {
    if (e instanceof BuildRefused) throw e;
    if ((e as NodeJS.ErrnoException).code !== "ENOENT") throw new BuildRefused("store_unusable");
  }
  const partial = path.join(store, `.partial-release-${digest.slice(0, 16)}-${process.pid}`);
  try {
    writeFileSync(partial, bytes, { flag: "wx", mode: 0o444 });
    chmodSync(partial, 0o444);
    if (sha256(readFileSync(partial)) !== digest) throw new BuildRefused("store_copy_mismatch", "release manifest");
    renameSync(partial, target);
  } catch (e) {
    rmSync(partial, { force: true });
    throw e;
  }
  return { releaseManifestSha256: digest, status: "installed" };
}

async function ledgerCmd(argv: readonly string[]) {
  const a = parseArgs(argv, ["--package", "--ledger", "--out"]);
  const ledger = readLedger(a["--ledger"]?.[0]);
  const pkg = await loadPackage(one(a, "--package"));
  const added = appendedPins(ledger.pins, pkg.editions);
  const text = ledgerText([...ledger.pins, ...added]);
  writeFileSync(one(a, "--out"), text, { flag: "wx", mode: 0o644 });
  return { cmd: "ledger", ok: true, before: ledger.pins.length, appended: added.length, after: ledger.pins.length + added.length, ledgerSha256: sha256(text) };
}

async function main(argv: readonly string[]): Promise<number> {
  const [cmd, ...rest] = argv;
  const run = { build, "build-pilot": buildPilot, verify, install, ledger: ledgerCmd, "synthetic-future": syntheticFuture }[cmd ?? ""];
  if (!run) throw new BuildRefused("usage", "build | build-pilot | verify | install | ledger | synthetic-future");
  console.info(JSON.stringify(await run(rest)));
  return 0;
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(import.meta.filename)) {
  main(process.argv.slice(2))
    .then((c) => process.exit(c))
    .catch((e: unknown) => {
      if (e instanceof BuildRefused) {
        console.error(JSON.stringify({ ok: false, code: e.code, detail: e.detail }));
      } else if (e && typeof e === "object" && "code" in e && (e as { name?: string }).name === "ReleaseRefused") {
        const r = e as { code: string; detail?: string };
        console.error(JSON.stringify({ ok: false, code: `package_refused:${r.code}`, detail: r.detail ?? "" }));
      } else {
        console.error(JSON.stringify({ ok: false, code: "unexpected_error" }));
      }
      process.exit(exitCodeFor(e));
    });
}

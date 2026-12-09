/**
 * Phase 07-D builder probe (local, offline): runs the TD-31 / TD-23 scenarios through buildMonth of the tree given as
 * argv[2] (the 07-C tree for fail-before, the 07-D tree for pass-after) and prints one TSV line per scenario:
 * name, outcome (built | refused:<code>), editions emitted (lessonKey@version) when built.
 *   tsx probe.ts <abs repo tree> <abs work dir (new)>
 */
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync } from "node:fs";
import path from "node:path";

const tree = process.argv[2]!;
const work = process.argv[3]!;
mkdirSync(work);
const lib = (await import(path.join(tree, "scripts/v2/package-builder/lib.ts"))) as typeof import("/Users/Apple/.codex/worktrees/teka-v2-p07d-content/teka_edu/scripts/v2/package-builder/lib");
const rl = (await import(path.join(tree, "scripts/v2/release-lib.ts"))) as typeof import("/Users/Apple/.codex/worktrees/teka-v2-p07d-content/teka_edu/scripts/v2/release-lib");
const SEP = "/Users/Apple/Documents/AppDev/Flutter/teka_edu-evidence/v2-september-2026/media-root";
type Pin = { lessonKey: string; versionNo: number; contentPin: string };
const KEYS = ["pilot.ps.les-mots-du-jardin", "pilot.ms.le-panier-d-oka", "pilot.gs.les-coquillages-d-oka"];
const opts = (name: string, o: Record<string, unknown>) => {
  const ledger = (o.ledger as Pin[] | undefined) ?? [];
  return { monthName: "september", exportRoot: tree, contentCommit: "0".repeat(40), contentTree: null, mediaRoot: SEP, ledger, prior: [], firstRelease: false, builder: { commit: "0".repeat(40), dirty: false }, out: path.join(work, name), ...o, ledgerSha256: ledger.length > 0 ? createHash("sha256").update(lib.ledgerText(ledger)).digest("hex") : null } as Parameters<typeof lib.buildMonth>[0];
};
const priorOf = (d: string) => lib.priorManifestFrom(readFileSync(path.join(d, "manifest.json")));
const rmOf = (d: string) => {
  const b = readFileSync(path.join(d, "release-manifest.json"));
  const rm = JSON.parse(b.toString("utf8")) as { inputs: { month: string }; package: { mediaManifestSha256: string; lessons: Pin[] } };
  return { sha256: createHash("sha256").update(b).digest("hex"), month: rm.inputs.month, mediaManifestSha256: rm.package.mediaManifestSha256, lessons: rm.package.lessons.map((l) => ({ lessonKey: l.lessonKey, versionNo: l.versionNo, contentPin: l.contentPin })) };
};
async function run(name: string, o: Record<string, unknown>) {
  try {
    await lib.buildMonth(opts(name, o));
    const eds = (await rl.loadPackage(path.join(work, name))).editions.map((e) => `${e.lessonKey}@${e.versionNo}`);
    console.info([name, "built", eds.slice(0, 6).join(",") + (eds.length > 6 ? `,…(${eds.length})` : "")].join("\t"));
  } catch (e) {
    const c = (e as { code?: string }).code ?? "error";
    console.info([name, `refused:${c}`, ((e as { detail?: string }).detail ?? "").slice(0, 160)].join("\t"));
  }
}
await lib.buildMonth(opts("sep", { firstRelease: true }));
const sep = path.join(work, "sep");
const ledger1 = rl.appendedPins([], (await rl.loadPackage(sep)).editions);
await lib.buildMonth(opts("b2", { ledger: ledger1, prior: [priorOf(sep)], releases: [rmOf(sep)], baselineEdition: 2 }));
const b2 = path.join(work, "b2");
const ledger2 = [...ledger1, ...rl.appendedPins(ledger1, (await rl.loadPackage(b2)).editions)];
const prior2 = [priorOf(sep), priorOf(b2)];
const rel2 = [rmOf(sep), rmOf(b2)];
const K = ledger2.find((p) => !KEYS.includes(p.lessonKey))!.lessonKey;
// A correction of K is simulated by a different recorded pin (the history agrees with the ledger).
const fixK = (ps: Pin[]) => ps.map((p) => (p.lessonKey === K ? { ...p, contentPin: "6".repeat(64) } : p));
const sepFixK = { ...rmOf(sep), lessons: fixK(rmOf(sep).lessons) };
await run("1-current-ledger-correction-of-K", { ledger: fixK(ledger2), prior: prior2, releases: [sepFixK, rmOf(b2)] });
await run("2-stale-pre-edition2-ledger-correction-of-K", { ledger: fixK(ledger1), prior: prior2, releases: [sepFixK, rmOf(b2)] });
await run("3-stale-ledger-only-older-release-manifest", { ledger: fixK(ledger1), prior: prior2, releases: [sepFixK] });
await run("4-no-release-manifest", { ledger: fixK(ledger2), prior: prior2 });
await run("5-partial-ledger-without-K", { ledger: ledger2.filter((p) => p.lessonKey !== K), prior: prior2, releases: [{ ...rmOf(sep), lessons: rmOf(sep).lessons.filter((l) => l.lessonKey !== K) }, rmOf(b2)] });
await run("6-partial-ledger-K-named-new", { ledger: ledger2.filter((p) => p.lessonKey !== K), prior: prior2, releases: [{ ...rmOf(sep), lessons: rmOf(sep).lessons.filter((l) => l.lessonKey !== K) }, rmOf(b2)], newKeys: [K] });
const odd = (ps: Pin[]) => ps.map((p) => (p.lessonKey === KEYS[0] ? { ...p, contentPin: "2".repeat(64) } : p));
await run("7-baseline-repin-differs-lockout", { ledger: odd(ledger1), prior: [priorOf(sep)], releases: [{ ...rmOf(sep), lessons: odd(rmOf(sep).lessons) }] });
try {
  const l7 = odd(ledger1);
  const eds = (await rl.loadPackage(path.join(work, "7-baseline-repin-differs-lockout"))).editions;
  const l7b = [...l7, ...rl.appendedPins(l7, eds)];
  await run("7b-next-build-after-recording-7", { ledger: l7b, prior: [priorOf(sep), priorOf(path.join(work, "7-baseline-repin-differs-lockout"))], releases: [{ ...rmOf(sep), lessons: odd(rmOf(sep).lessons) }, rmOf(path.join(work, "7-baseline-repin-differs-lockout"))] });
} catch {
  console.info(["7b-next-build-after-recording-7", "not_applicable", "scenario 7 wrote no package"].join("\t"));
}
console.info(["K", K].join("\t"));

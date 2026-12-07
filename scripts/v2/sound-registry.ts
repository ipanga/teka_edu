/**
 * Build or check the V2 sound-asset registry (docs/v2-phase06/SOUND-REGISTRY.md). Read-only on every input; offline.
 *
 *   tsx scripts/v2/sound-registry.ts [--sources FILE] [--month NAME=MEDIA_ROOT ...] [--provenance FILE ...]
 *       [--decisions FILE ...] [--recordings FILE] [--out DIR] [--full-out DIR] [--check]
 *
 * --sources   defaults to docs/v2-phase06/sound-registry/sources.json (roots, September catalog, month media roots,
 *             synthesis records, decision exports). --month adds or replaces one month: `--month january=<root>` reads
 *             <root>/manifest.json, content/v2/january/*\/*.json and docs/v2-january/media/needs-sound-asset.tsv, and
 *             picks up synthesis records found next to the root (../audio-ws/out/*-audio.json, ../sources/*-audio.json).
 * --out       committed outputs (default docs/v2-phase06/sound-registry): sound-registry.tsv, sound-ids.lock.tsv,
 *             sound-registry.summary.json, sound-registry.schema.json.
 * --full-out  also write the full registry (sound-registry.json + SHA256SUMS) to this directory (outside Git).
 * --check     rebuild in memory and compare with the files in --out (and --full-out when given); exit 1 on any
 *             difference. Writes nothing.
 * Every file is re-hashed and measured. Nothing here approves, releases or clears rights.
 */
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { z } from "zod";
import { soundRegistry, type SoundRegistry } from "../../src/shared/contracts/v2/sound-registry";
import { buildRegistry, lockTsv, parseLock, type BuildInput, type LockRow, type MeasuredFile, type ProvenanceIn } from "./sound-registry/build";
import {
  emptyDecisions, fallbackProvenance, loadMonth, loadNeeds, loadProvenance, loadRecordings, loadSeptember, measure, mergeDecisions,
  MONTH_CODES, pointer, resolvePointer, sha256Of, type ProvenanceSource, type Roots,
} from "./sound-registry/io";

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const DEFAULT_OUT = path.join(REPO, "docs/v2-phase06/sound-registry");

const sourcesFile = z.strictObject({
  schema: z.literal("teka-v2-sound-registry-sources/1"),
  roots: z.strictObject({ evidence: z.string().optional(), main: z.string().optional() }),
  september: z.string().nullable(),
  months: z.record(z.string(), z.strictObject({ root: z.string(), fallbackTool: z.string().optional(), fallbackRunLog: z.string().optional() })),
  provenance: z.array(z.strictObject({ path: z.string(), tool: z.string().nullable() })),
  decisions: z.array(z.string()),
});

export type CliArgs = { sources: string; months: [string, string][]; provenance: string[]; decisions: string[]; recordings: string | null; out: string; fullOut: string | null; check: boolean };

export function parseArgs(argv: string[]): CliArgs {
  const a: CliArgs = { sources: path.join(DEFAULT_OUT, "sources.json"), months: [], provenance: [], decisions: [], recordings: null, out: DEFAULT_OUT, fullOut: null, check: false };
  for (let i = 0; i < argv.length; i++) {
    const k = argv[i]!;
    const v = () => {
      const x = argv[++i];
      if (x === undefined) throw new Error(`${k} needs a value`);
      return x;
    };
    if (k === "--sources") a.sources = path.resolve(v());
    else if (k === "--month") {
      const [name, root] = v().split(/=(.*)/s);
      if (!name || !root || !MONTH_CODES[name]) throw new Error(`--month expects NAME=MEDIA_ROOT with a known month name, got ${argv[i]}`);
      a.months.push([name, path.resolve(root)]);
    } else if (k === "--provenance") a.provenance.push(path.resolve(v()));
    else if (k === "--decisions") a.decisions.push(path.resolve(v()));
    else if (k === "--recordings") a.recordings = path.resolve(v());
    else if (k === "--out") a.out = path.resolve(v());
    else if (k === "--full-out") a.fullOut = path.resolve(v());
    else if (k === "--check") a.check = true;
    else throw new Error(`unknown argument ${k}`);
  }
  return a;
}

/** Synthesis records stored next to a month root by the month tools (audio-ws/out, sources). */
function discoverRecords(root: string): string[] {
  const parent = path.dirname(root);
  const out: string[] = [];
  for (const sub of ["audio-ws/out", "sources"]) {
    const d = path.join(parent, sub);
    if (existsSync(d)) for (const f of readdirSync(d).sort()) if (/-audio\.json$/.test(f)) out.push(path.join(d, f));
  }
  return out;
}

export function collect(a: CliArgs): { input: BuildInput; loaderWarnings: string[] } {
  const src = sourcesFile.parse(JSON.parse(readFileSync(a.sources, "utf8")));
  const roots: Roots = { repo: REPO, evidence: src.roots.evidence, main: src.roots.main };
  const inputs: BuildInput["inputs"] = [{ label: pointer(a.sources, roots), sha256: sha256Of(readFileSync(a.sources)) }];
  const warnings: string[] = [];
  const packages: BuildInput["packages"] = [];
  const usages: BuildInput["usages"] = [];
  const filePaths = new Map<string, string>();
  const decisions = emptyDecisions();
  const months: string[] = [];

  if (src.september) {
    const s = loadSeptember(resolvePointer(src.september, roots), REPO, roots);
    packages.push(...s.refs);
    usages.push(...s.usages);
    s.files.forEach((p, sha) => filePaths.set(sha, p));
    for (const [sha, list] of s.history) decisions.decisions.set(sha, [...(decisions.decisions.get(sha) ?? []), ...list]);
    inputs.push(...s.inputs);
    months.push(MONTH_CODES.september!);
  }
  const monthList = new Map(Object.entries(src.months).map(([n, m]) => [n, { root: resolvePointer(m.root, roots), fallbackTool: m.fallbackTool, fallbackRunLog: m.fallbackRunLog }]));
  for (const [n, root] of a.months) monthList.set(n, { root, fallbackTool: monthList.get(n)?.fallbackTool, fallbackRunLog: monthList.get(n)?.fallbackRunLog });
  const provSources: ProvenanceSource[] = src.provenance.map((p) => ({ path: p.path, tool: p.tool }));
  const needs: BuildInput["needs"] = [];
  const fallbacks: { refs: BuildInput["packages"]; tool: string; runLog: string }[] = [];
  for (const [name, m] of [...monthList.entries()].sort(([x], [y]) => (MONTH_CODES[x]! < MONTH_CODES[y]! ? -1 : 1))) {
    const pkg = loadMonth(name, m.root, REPO, roots);
    packages.push(...pkg.refs);
    usages.push(...pkg.usages);
    pkg.files.forEach((p, sha) => filePaths.set(sha, p));
    inputs.push(...pkg.inputs);
    warnings.push(...pkg.warnings);
    months.push(MONTH_CODES[name]!);
    const tool = existsSync(path.join(REPO, `docs/v2-${name}/tools/synth-${name}.py`)) ? `repo:docs/v2-${name}/tools/synth-${name}.py` : null;
    for (const rec of discoverRecords(m.root)) {
      const p = pointer(rec, roots);
      if (!provSources.some((s) => s.path === p)) provSources.push({ path: rec, tool });
    }
    if (m.fallbackTool && m.fallbackRunLog) fallbacks.push({ refs: pkg.refs, tool: m.fallbackTool, runLog: m.fallbackRunLog });
    const nd = loadNeeds(name, REPO, roots);
    needs.push(...nd.rows);
    if (nd.input) inputs.push(nd.input);
  }
  for (const p of a.provenance) provSources.push({ path: p, tool: null });
  const prov = loadProvenance(provSources, roots);
  inputs.push(...prov.inputs);
  const provenance = new Map<string, ProvenanceIn>(prov.map);
  for (const f of fallbacks)
    for (const ref of f.refs)
      if (!provenance.has(ref.sha256)) {
        const fb = fallbackProvenance(ref, f.tool, f.runLog);
        if (fb) provenance.set(ref.sha256, fb);
      }

  for (const d of [...src.decisions.map((p) => resolvePointer(p, roots)), ...a.decisions]) {
    const raw = readFileSync(d);
    const label = pointer(d, roots);
    mergeDecisions(decisions, JSON.parse(raw.toString("utf8")), label);
    inputs.push({ label, sha256: sha256Of(raw) });
  }

  let recordings: BuildInput["recordings"] = [];
  if (a.recordings) {
    const r = loadRecordings(a.recordings, roots);
    recordings = r.files;
    r.paths.forEach((p, sha) => filePaths.set(sha, p));
    inputs.push(r.input);
  }

  const lockPath = path.join(a.out, "sound-ids.lock.tsv");
  const lock: LockRow[] = existsSync(lockPath) ? parseLock(readFileSync(lockPath, "utf8")) : [];

  const files = new Map<string, MeasuredFile>();
  const wanted = new Set([...packages.map((p) => p.sha256), ...recordings.map((r) => r.sha256)]);
  for (const sha of [...wanted].sort()) {
    const p = filePaths.get(sha);
    if (!p || !existsSync(p)) throw new Error(`no bytes for ${sha} (expected ${p ?? "a file in the package"})`);
    files.set(sha, measure(p, sha));
  }
  return { input: { inputs, months, packages, files, usages, provenance, decisions, needs, recordings, lock }, loaderWarnings: warnings };
}

/** The committed summary: counts, inputs, requests and every entry that is sensitive, flagged or reviewed. */
export function summaryOf(reg: SoundRegistry, fullSha256: string, fullBytes: number) {
  const notable = reg.assets.filter((a) => a.soundSensitive || a.flags.length || a.recordingRequests.length || a.review.decision || Object.values(a.review.gates).some(Boolean));
  return {
    schema: "teka-v2-sound-registry-summary/1",
    fullRegistry: { file: "sound-registry.json", sha256: fullSha256, bytes: fullBytes, location: "evidence:sound-registry-v1/" },
    months: reg.months,
    releaseApproval: reg.releaseApproval,
    rightsApproval: reg.rightsApproval,
    educationalApproval: reg.educationalApproval,
    counts: reg.counts,
    byCategory: reg.byCategory,
    byMonth: reg.byMonth,
    byCategoryAndMonth: Object.fromEntries(reg.months.map((m) => [m, Object.fromEntries(Object.keys(reg.byCategory).map((c) => [c, reg.assets.filter((a) => a.category === c && a.months.includes(m)).length]))])),
    inputs: reg.inputs,
    warnings: reg.warnings,
    requests: reg.requests,
    notableAssets: notable,
  };
}

function main() {
  const a = parseArgs(process.argv.slice(2));
  const { input, loaderWarnings: extra } = collect(a);
  const out = buildRegistry(input);
  const reg = soundRegistry.parse({ ...out.registry, warnings: [...new Set([...out.registry.warnings, ...extra])].sort() });
  const full = JSON.stringify(reg, null, 1) + "\n";
  const fullSha = sha256Of(full);
  const files: [string, string][] = [
    [path.join(a.out, "sound-registry.tsv"), out.tsv],
    [path.join(a.out, "sound-ids.lock.tsv"), lockTsv(out.lock)],
    [path.join(a.out, "sound-registry.summary.json"), JSON.stringify(summaryOf(reg, fullSha, Buffer.byteLength(full)), null, 1) + "\n"],
    [path.join(a.out, "sound-registry.schema.json"), JSON.stringify(z.toJSONSchema(soundRegistry), null, 1) + "\n"],
  ];
  if (a.fullOut) {
    files.push([path.join(a.fullOut, "sound-registry.json"), full]);
    files.push([path.join(a.fullOut, "SHA256SUMS"), `${fullSha}  sound-registry.json\n`]);
  }
  if (a.check) {
    const diffs = files.filter(([p, c]) => !existsSync(p) || readFileSync(p, "utf8") !== c).map(([p]) => path.relative(REPO, p) || p);
    if (diffs.length) {
      console.error(`sound registry out of date: ${diffs.join(", ")}`);
      process.exit(1);
    }
    console.info(`sound registry up to date: ${reg.counts.files} files, ${reg.counts.recordingRequests} recording requests`);
    return;
  }
  for (const [p, c] of files) {
    mkdirSync(path.dirname(p), { recursive: true });
    writeFileSync(p, c);
  }
  console.info(JSON.stringify({ counts: reg.counts, byCategory: reg.byCategory, byMonth: reg.byMonth, warnings: reg.warnings.length, fullSha256: fullSha }, null, 1));
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();

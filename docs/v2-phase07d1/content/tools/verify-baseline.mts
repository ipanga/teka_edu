/**
 * Phase 07-D content, goal 2: the three reconstructed 2026-09-03 edition-2 sources against the content recorded in the
 * owner-preview database (export of query.sh, read-only). Offline; reads only. usage: tsx verify.mts <repo> <db export dir>
 * Prints one JSON document: per grade and edition, every comparison with its result.
 */
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import path from "node:path";

const repo = process.argv[2]!;
const dir = process.argv[3]!;
const imp = async (rel: string) => import(path.join(repo, rel));
const { canonicalJson } = await imp("src/server/v2/application/importer.ts");
const { digestOf } = await imp("scripts/v2/release-lib.ts");
const { pilotLesson } = await imp("src/shared/contracts/v2/pilot.ts");
const { SEPTEMBER_BASELINE, SEPTEMBER_BASELINE_EDITION_2 } = await imp("scripts/v2/september.ts");
const { loadSourceMedia, septemberCandidates, baselineKey } = await imp("scripts/v2/package-builder/lib.ts");
const SEP_ROOT = "/Users/Apple/Documents/AppDev/Flutter/teka_edu-evidence/v2-september-2026/media-root";
const P07C = "/Users/Apple/Documents/AppDev/Flutter/teka_edu-evidence/phase07c/content/baseline-v2-provenance/db-editions-2026-09-03.json";
const sha = (b: Buffer | string) => createHash("sha256").update(b).digest("hex");
type Row = { lesson_key: string; version_no: number; content_sha256: string; recomputed_sha256: string; content: unknown; created_at: string; created_by_email: string | null; id: string };
const db = JSON.parse(readFileSync(path.join(dir, "db-editions-2026-09-03.json"), "utf8")) as Row[];
const p07c = JSON.parse(readFileSync(P07C, "utf8")) as Row[];
const src = await loadSourceMedia(SEP_ROOT);
const built: Record<number, { slot: string; content: unknown }[]> = {};
for (const ed of [1, 2]) built[ed] = (await septemberCandidates(repo, src.index, ed)).candidates;
const out: Record<string, unknown>[] = [];
let failures = 0;
const check = (o: Record<string, unknown>, name: string, ok: boolean, detail?: unknown) => {
  (o.checks as unknown[]).push({ name, ok, ...(detail === undefined ? {} : { detail }) });
  if (!ok) failures++;
};
for (const grade of ["PS", "MS", "GS"] as const) {
  const key = baselineKey(SEPTEMBER_BASELINE[grade].source, grade);
  for (const ed of [1, 2] as const) {
    const row = db.find((r) => r.lesson_key === key && r.version_no === ed)!;
    const old = p07c.find((r) => r.lesson_key === key && r.version_no === ed)!;
    const pin = ed === 2 ? SEPTEMBER_BASELINE_EDITION_2[grade].contentPin : SEPTEMBER_BASELINE_EDITION_2[grade].v1ContentPin;
    const srcRel = ed === 2 ? SEPTEMBER_BASELINE_EDITION_2[grade].source : SEPTEMBER_BASELINE[grade].source;
    const srcBytes = readFileSync(path.join(repo, srcRel));
    const pubRel = `docs/v2-phase07c/content/baseline-edition-2/${path.basename(SEPTEMBER_BASELINE[grade].source, ".json")}.edition-${ed}.published.json`;
    const pub = JSON.parse(readFileSync(path.join(repo, pubRel), "utf8"));
    const c = built[ed]!.find((x) => x.slot === `2026-09-03/${grade}`)!;
    const o: Record<string, unknown> = { grade, lessonKey: key, version: ed, editionId: row.id, createdAt: row.created_at, createdBy: row.created_by_email, dbContentSha256: row.content_sha256, source: srcRel, sourceSha256: sha(srcBytes), builderPin: pin, checks: [] };
    check(o, "db content_sha256 = teka_jsonb_sha256(content) recomputed in the DB", row.content_sha256 === row.recomputed_sha256);
    check(o, "db content = 07-C export of the 2026-12-08 dump (content and sha)", canonicalJson(row.content) === canonicalJson(old.content) && row.content_sha256 === old.content_sha256);
    check(o, "db content = committed published JSON (baseline-edition-2/)", canonicalJson(row.content) === canonicalJson(pub), pubRel);
    check(o, "digestOf(db content) = builder pin (scripts/v2/september.ts)", digestOf(pilotLesson.parse(row.content)) === pin);
    check(o, "builder pinning of the committed source (real September media root) = db content", canonicalJson(JSON.parse(JSON.stringify(c.content))) === canonicalJson(row.content));
    if (ed === 2) check(o, "edition-2 source sha256 = recorded sourceSha256", sha(srcBytes) === SEPTEMBER_BASELINE_EDITION_2[grade].sourceSha256);
    out.push(o);
  }
}
console.info(JSON.stringify({ schema: "teka-v2-p07d-baseline-db-verify/1", mediaRootManifestSha256: sha(src.manifestBytes), dbExport: dir, failures, results: out }, null, 1));
process.exit(failures === 0 ? 0 : 1);

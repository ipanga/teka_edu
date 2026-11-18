/**
 * Phase 4 OFFLINE upload-candidate assembler (pure: never writes a file, never connects to a database or network).
 *
 * Reads the month's 44 draft lesson files and its asset manifest, validates them with the EXISTING accepted code,
 * and prints ONE import document on stdout, in one of two explicit formats:
 *   - `--format browser` (DEFAULT): the /pedagogie upload FILE, exactly { lessons, assets } (`importFileShape`). The
 *     upload form refuses a file that holds `expectedLatestRevisionNo`: the page adds the latest revision number it
 *     showed (ReviewForms.tsx ImportRevisionForm), so the file itself never carries it.
 *   - `--format api` (opt-in; the pre-2026-11-16 default output, byte-identical): the canonical editorial import
 *     REQUEST body { expectedLatestRevisionNo: 0, lessons, assets }, the exact shape of `importRevisionBody`
 *     (src/shared/contracts/editorial.ts). Not accepted by the upload form.
 * The browser file is the API body minus its first member, every other byte identical. Nothing else is invented: no package or
 * revision id, no curriculum revision id, no manifest, digest, actor, scope or QA field (the server derives all of
 * them at a later, normal, human import). A compact JSON summary (no base64) goes to stderr.
 *
 * Checks, in order (any failure: exit 1, nothing on stdout):
 *   - strict arguments (only `--month YYYY-MM`, default 2026-09, and `--format browser|api`, default browser; each at
 *     most once), parsed before any file is read;
 *   - the accepted curriculum sources' pinned bytes / SHA-256, then the accepted projection (`buildProjection`);
 *   - complete coverage: exactly the month's eligible PS and GS slots, one regular file each, nothing else;
 *   - per lesson: strict `lessonContent`, real learning day, path = level / date, canonical origin, no fixture
 *     notice, `validateLesson(…, { rules: "teka-lesson-rules/2" })` against the TRUSTED slot tags, no reserved
 *     marker (canonical_local: neither [FICTIF] nor [ESSAI SYNTHÉTIQUE]), context-limited / SR-COLL observations
 *     `home_preparatory`;
 *   - assets: each manifest entry's primaryImportDerivative only (prepared widths are never imported); real-path
 *     containment inside content/monthly/<month>/assets/web/ (no symlink anywhere below the repository root, as for
 *     the lesson files and the manifest); bytes / SHA-256 / dimensions equal the manifest; descriptor texts free of
 *     reserved markers; an explicit `licence` (string or null, never coerced); `assetInput`; the accepted SQL
 *     provenance / licence pairing of migration 0022 (licensed <=> licence not null; Root finding M35); then the
 *     ACCEPTED pure server check `checkAsset`
 *     (src/server/editorial/assets.ts: strict base64, size, SHA-256, magic bytes, metadata and full pixel decode);
 *   - bindings: every lesson illustration names an asset of the body, every asset is used by at least one lesson;
 *   - limits: <= 64 lessons, <= 8 assets, <= 512 KiB per asset, <= 2 MiB of assets, <= 4 MiB request body;
 *   - the body parses with the strict `importRevisionBody` and the parse result is deep-equal to the body (no
 *     trimming, no unknown key, no lost field);
 *   - `--format browser` only: the printed file passes the upload form's own `parseImportFile` losslessly (including
 *     its file byte bound); `--format api` runs exactly the former checks, nothing more.
 * Usage (repository root): tsx tools/content/assemble-upload.ts [--month YYYY-MM] [--format browser|api]
 * This is an OFFLINE INPUT candidate, not a database package revision: it binds to nothing until a human imports it.
 */
import { createHash } from "node:crypto";
import { existsSync, lstatSync, readdirSync, readFileSync, realpathSync } from "node:fs";
import path from "node:path";
import { isDeepStrictEqual } from "node:util";
import { buildProjection } from "../../src/server/curriculum/build";
import {
  CALENDAR_PATH,
  COMPETENCIES_PATH,
  CURRICULUM_ACADEMIC_YEAR,
  CURRICULUM_IMPORTER_VERSION,
  CURRICULUM_SOURCE_GIT_WITNESS,
  CURRICULUM_SOURCES,
  MATRIX_PATH,
  manifestText,
} from "../../src/server/curriculum/source";
import { checkAsset } from "../../src/server/editorial/assets";
import {
  IMPORT_MAX_ASSET_BYTES,
  IMPORT_MAX_ASSETS,
  IMPORT_MAX_BODY_BYTES,
  IMPORT_MAX_LESSONS,
  assetInput,
  importRevisionBody,
  type AssetInput,
} from "../../src/shared/contracts/editorial";
import { parseImportFile } from "../../src/shared/contracts/editorial-ui";
import { isLearningDay } from "../../src/shared/contracts/learning-dates";
import { LESSON_RULES_CONSOLIDATION, isConsolidationSlot, lessonContent, validateLesson, type SlotTag } from "../../src/shared/contracts/lesson";
import { documentHasReservedMarker, scopeTextIssue } from "../../src/shared/contracts/provenance";

const ROOT = path.resolve(import.meta.dirname, "../..");
const REAL_ROOT = realpathSync(ROOT);
const USAGE = "usage: tsx tools/content/assemble-upload.ts [--month YYYY-MM] [--format browser|api]";
/** Real-path containment: `p` exists, no symlink sits anywhere between the repository root and it, and it is `dir` or below. */
function contained(p: string, dir: string): boolean {
  if (!existsSync(p)) return false;
  const real = realpathSync(p);
  return real === path.join(REAL_ROOT, path.relative(ROOT, p)) && (real === dir || real.startsWith(dir + path.sep));
}

const problems: string[] = [];
function fail(reason: string): never {
  console.error(JSON.stringify({ ok: false, error: reason, problems }));
  process.exit(1);
}
const sha = (b: Buffer | string) => createHash("sha256").update(b).digest("hex");

// 0. Strict arguments.
let month = "2026-09";
let format: "browser" | "api" = "browser";
const argv = process.argv.slice(2);
const seenFlags = new Set<string>();
for (let i = 0; i < argv.length; i += 2) {
  const flag = argv[i];
  const value = argv[i + 1];
  if ((flag !== "--month" && flag !== "--format") || seenFlags.has(flag) || value === undefined || value.startsWith("--")) {
    console.error(USAGE);
    process.exit(2);
  }
  seenFlags.add(flag);
  if (flag === "--month") month = value;
  else if (value === "browser" || value === "api") format = value;
  else {
    console.error(`unknown format\n${USAGE}`);
    process.exit(2);
  }
}
if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) {
  console.error(`malformed month\n${USAGE}`);
  process.exit(2);
}

// 1. Accepted sources and the trusted projection.
for (const pin of CURRICULUM_SOURCES) {
  const bytes = readFileSync(path.join(ROOT, pin.path));
  if (bytes.length !== pin.bytes || sha(bytes) !== pin.sha256) problems.push(`source_pin:${pin.path}`);
}
if (problems.length > 0) fail("accepted_source_pin_mismatch");
const read = (p: string) => readFileSync(path.join(ROOT, p), "utf8");
const projection = buildProjection({ competencies: read(COMPETENCIES_PATH), calendar: read(CALENDAR_PATH), matrix: read(MATRIX_PATH) });
type Rec = { id: string; context_limited?: boolean; shared_rule_refs?: string[] };
const records = new Map((JSON.parse(read(COMPETENCIES_PATH)) as { records: Rec[] }).records.map((r) => [r.id, r]));
const contextLimited = (id: string) => {
  const r = records.get(id);
  return r !== undefined && (r.context_limited === true || (r.shared_rule_refs ?? []).includes("SR-COLL"));
};
const LEVEL_ORDER = ["PS", "GS"] as const;
const slots = projection.lessonSlot
  .filter((s) => s.month === month)
  .sort((a, b) => LEVEL_ORDER.indexOf(a.level as "PS" | "GS") - LEVEL_ORDER.indexOf(b.level as "PS" | "GS") || (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
if (slots.length === 0) fail(`no eligible slot in ${month}`);
if (slots.length > IMPORT_MAX_LESSONS) fail("too_many_lessons_for_one_import");
const tagsOf = (level: string, date: string): SlotTag[] =>
  projection.lessonSlotTag
    .filter((t) => t.level === level && t.date === date)
    .map((t) => ({ kind: t.kind, competencyId: t.competency_id, readinessCheck: t.readiness_check }));

// 2. Coverage: exactly the expected files, nothing else.
const lessonsDir = path.join(ROOT, "content", "monthly", month, "lessons");
const realLessonsDir = path.join(REAL_ROOT, "content", "monthly", month, "lessons");
if (!contained(lessonsDir, realLessonsDir)) fail("lessons_directory_missing_or_not_contained");
const expected = new Set(slots.map((s) => `${s.level}/${s.date}.json`));
for (const entry of existsSync(lessonsDir) ? readdirSync(lessonsDir) : []) {
  if (!["PS", "GS"].includes(entry) || !lstatSync(path.join(lessonsDir, entry)).isDirectory()) problems.push(`unexpected:${entry}`);
}
for (const level of LEVEL_ORDER) {
  const d = path.join(lessonsDir, level);
  if (!existsSync(d)) continue;
  for (const f of readdirSync(d)) if (!expected.has(`${level}/${f}`) || !lstatSync(path.join(d, f)).isFile()) problems.push(`unexpected:${level}/${f}`);
}

// 3. Lessons.
const lessons: unknown[] = [];
const perLesson: { slot: string; fileSha256: string; fileBytes: number; consolidation: boolean; illustrations: string[] }[] = [];
for (const s of slots) {
  const rel = `${s.level}/${s.date}.json`;
  const file = path.join(lessonsDir, rel);
  if (!contained(file, realLessonsDir) || !lstatSync(file).isFile()) {
    problems.push(`missing_or_not_contained:${rel}`);
    continue;
  }
  const bytes = readFileSync(file);
  let raw: unknown;
  try {
    raw = JSON.parse(bytes.toString("utf8"));
  } catch {
    problems.push(`json:${rel}`);
    continue;
  }
  const parsed = lessonContent.safeParse(raw);
  if (!parsed.success) {
    problems.push(...parsed.error.issues.map((i) => `schema:${rel}:${i.path.join(".")}:${i.code}`));
    continue;
  }
  const l = parsed.data;
  const tags = tagsOf(s.level, s.date);
  const issues = [
    ...(isLearningDay(l.date) ? [] : ["invalid_date"]),
    ...(l.level === s.level && l.date === s.date ? [] : ["path_level_date_mismatch"]),
    ...(l.contentOrigin === "canonical" ? [] : ["content_origin_not_canonical"]),
    ...(l.fixtureNotice === undefined ? [] : ["fixture_notice_present"]),
    ...validateLesson(l, tags, { rules: LESSON_RULES_CONSOLIDATION }),
    ...(documentHasReservedMarker(raw) ? ["reserved_marker"] : []),
    ...l.observation.filter((o) => contextLimited(o.competencyId) && o.evidenceScope !== "home_preparatory").map((o) => `context_limited_scope:${o.competencyId}`),
  ];
  problems.push(...issues.map((i) => `${rel}:${i}`));
  lessons.push(raw);
  perLesson.push({
    slot: `${s.level} ${s.date}`,
    fileSha256: sha(bytes),
    fileBytes: bytes.length,
    consolidation: isConsolidationSlot(tags),
    illustrations: (l.illustrations ?? []).map((x) => `${x.mediaSha256}@${x.activityIndex ?? "lesson"}`),
  });
}

// 4. Assets: primary import derivatives only.
type ManifestEntry = {
  name?: unknown;
  altFr?: unknown;
  provenanceKind?: unknown;
  provenanceReference?: unknown;
  licence?: unknown;
  derivatives?: unknown;
  primaryImportDerivative?: { path?: unknown; mediaSha256?: unknown; bytes?: unknown; mediaType?: unknown };
};
const assetsDir = path.join(ROOT, "content", "monthly", month, "assets");
const realAssetsDir = path.join(REAL_ROOT, "content", "monthly", month, "assets");
const realWebDir = path.join(realAssetsDir, "web");
const manifestPath = path.join(assetsDir, "manifest.json");
if (existsSync(manifestPath) && (!contained(manifestPath, realAssetsDir) || !lstatSync(manifestPath).isFile())) fail("asset_manifest_not_contained");
const manifest = existsSync(manifestPath) ? (JSON.parse(readFileSync(manifestPath, "utf8")) as { month?: unknown; assets?: ManifestEntry[] }) : { month, assets: [] };
if (manifest.month !== month || !Array.isArray(manifest.assets)) fail("asset_manifest_shape");
const assets: AssetInput[] = [];
const assetSummary: { name: string; mediaSha256: string; mediaType: string; bytes: number; width: number; height: number; base64Chars: number }[] = [];
let assetTotal = 0;
for (const entry of manifest.assets ?? []) {
  const p = entry.primaryImportDerivative;
  const name = String(entry.name);
  if (!p || typeof p.path !== "string" || typeof p.mediaSha256 !== "string" || typeof p.bytes !== "number" || p.mediaType !== "image/webp") {
    problems.push(`asset_descriptor:${name}`);
    continue;
  }
  const abs = path.resolve(ROOT, p.path);
  if (!contained(abs, realWebDir) || !lstatSync(abs).isFile()) {
    problems.push(`asset_path:${name}`);
    continue;
  }
  const bytes = readFileSync(abs);
  const listed = Array.isArray(entry.derivatives) ? (entry.derivatives as { path?: unknown; width?: unknown; height?: unknown; sha256?: unknown }[]).find((d) => d.path === p.path) : undefined;
  if (bytes.length !== p.bytes || sha(bytes) !== p.mediaSha256 || !listed || listed.sha256 !== p.mediaSha256) problems.push(`asset_bytes:${name}`);
  for (const text of [entry.altFr, entry.provenanceReference, entry.licence]) {
    if (typeof text === "string" && scopeTextIssue("canonical_local", text, false) !== null) problems.push(`asset_marker:${name}`);
  }
  // The manifest must state `licence` explicitly (a string or JSON null): a missing key is never coerced to null.
  if (!Object.prototype.hasOwnProperty.call(entry, "licence")) {
    problems.push(`asset_licence_missing:${name}`);
    continue;
  }
  const bytesBase64 = bytes.toString("base64");
  const candidate = {
    mediaSha256: p.mediaSha256,
    mediaType: p.mediaType,
    bytesBase64,
    altFr: entry.altFr,
    provenanceKind: entry.provenanceKind,
    provenanceReference: entry.provenanceReference,
    licence: entry.licence,
  };
  const checked = assetInput.safeParse(candidate);
  if (!checked.success) {
    problems.push(...checked.error.issues.map((i) => `assetInput:${name}:${i.path.join(".")}:${i.code}`));
    continue;
  }
  if (!isDeepStrictEqual(checked.data, candidate)) problems.push(`assetInput_transformed:${name}`);
  // M35: the accepted SQL import (migration 0022, teka_editorial_import_revision) refuses
  // ((provenanceKind = 'licensed') <> (licence IS NOT NULL)): codex_generated needs licence null, licensed needs a text.
  if ((checked.data.provenanceKind === "licensed") !== (checked.data.licence !== null)) {
    problems.push(`asset_provenance_licence_pair:${name}:${checked.data.provenanceKind}:${checked.data.licence === null ? "null" : "text"}`);
    continue;
  }
  // The accepted server-side pure check (strict base64, size, SHA-256, magic bytes, metadata, FULL pixel decode).
  const decoded = await checkAsset(checked.data);
  if (!decoded.ok) {
    problems.push(`checkAsset:${name}:${decoded.code}:${decoded.reason}`);
    continue;
  }
  if (!decoded.bytes.equals(bytes)) problems.push(`asset_decoded_bytes:${name}`);
  if (!listed || listed.width !== decoded.width || listed.height !== decoded.height) problems.push(`asset_manifest_dimensions:${name}`);
  assetTotal += bytes.length;
  assets.push(checked.data);
  assetSummary.push({ name, mediaSha256: p.mediaSha256, mediaType: p.mediaType, bytes: bytes.length, width: decoded.width, height: decoded.height, base64Chars: bytesBase64.length });
}
if (assets.length > IMPORT_MAX_ASSETS) problems.push("too_many_assets");
if (assetTotal > IMPORT_MAX_ASSET_BYTES) problems.push("asset_total_too_large");
if (new Set(assets.map((a) => a.mediaSha256)).size !== assets.length) problems.push("duplicate_asset_sha");

// 5. Bindings: no orphan reference in either direction.
const assetShas = new Set(assets.map((a) => a.mediaSha256));
const used = new Set<string>();
for (const l of perLesson) {
  for (const ref of l.illustrations) {
    const media = ref.split("@")[0] ?? "";
    used.add(media);
    if (!assetShas.has(media)) problems.push(`illustration_without_asset:${l.slot}:${media}`);
  }
}
for (const a of assets) if (!used.has(a.mediaSha256)) problems.push(`asset_not_referenced:${a.mediaSha256}`);

// 6. The body, through the strict accepted import contract, with a lossless round trip.
const body = { expectedLatestRevisionNo: 0, lessons, assets };
const strict = importRevisionBody.safeParse(body);
if (!strict.success) problems.push(...strict.error.issues.slice(0, 20).map((i) => `importRevisionBody:${i.path.join(".")}:${i.code}`));
else if (!isDeepStrictEqual(strict.data, body)) problems.push("importRevisionBody_transformed");
const apiText = JSON.stringify(body);
const bodyBytes = Buffer.byteLength(apiText, "utf8");
if (bodyBytes > IMPORT_MAX_BODY_BYTES) problems.push("body_too_large");
if (!isDeepStrictEqual(JSON.parse(apiText), body)) problems.push("json_round_trip");
// 7. Browser format only: the upload file, through the upload form's OWN parser (which also enforces the file byte
// bound). `--format api` keeps exactly the former checks and valid range.
let text = apiText;
if (format === "browser") {
  const file = { lessons, assets };
  text = JSON.stringify(file);
  const ui = parseImportFile(text);
  if (!ui.ok) problems.push(`parseImportFile:${ui.reason}`, ...ui.issues.map((i) => `parseImportFile:${i.path}:${i.code}`));
  else if (!isDeepStrictEqual(ui.file, file)) problems.push("parseImportFile_transformed");
}
const counts = { PS: perLesson.filter((l) => l.slot.startsWith("PS ")).length, GS: perLesson.filter((l) => l.slot.startsWith("GS ")).length };
if (perLesson.length !== slots.length) problems.push("incomplete_coverage");
if (problems.length > 0) fail("candidate_invalid");

process.stdout.write(text);
console.error(
  JSON.stringify({
    ok: true,
    kind: "offline_input_candidate (not a database package revision; no manifest or digest binding until a human import)",
    month,
    rules: LESSON_RULES_CONSOLIDATION,
    curriculum: {
      importerVersion: CURRICULUM_IMPORTER_VERSION,
      academicYear: CURRICULUM_ACADEMIC_YEAR,
      sourceGitWitness: CURRICULUM_SOURCE_GIT_WITNESS,
      sourcePins: CURRICULUM_SOURCES.map((p) => ({ path: p.path, bytes: p.bytes, sha256: p.sha256 })),
      sourcePinsTextSha256: sha(manifestText(CURRICULUM_SOURCES)),
      slotsInYear: projection.lessonSlot.length,
      slotsInMonth: slots.length,
    },
    coverage: { lessons: perLesson.length, ...counts, consolidation: perLesson.filter((l) => l.consolidation).length },
    limits: { assets: `${assets.length}/${IMPORT_MAX_ASSETS}`, assetBytes: `${assetTotal}/${IMPORT_MAX_ASSET_BYTES}`, bodyBytes: `${bodyBytes}/${IMPORT_MAX_BODY_BYTES}` },
    format,
    body:
      format === "api"
        ? { expectedLatestRevisionNo: 0, bytes: bodyBytes, sha256: sha(text) }
        : { kind: "browser_upload_file (the page supplies expectedLatestRevisionNo)", bytes: Buffer.byteLength(text, "utf8"), sha256: sha(text) },
    assets: assetSummary,
    lessons: perLesson,
  }),
);

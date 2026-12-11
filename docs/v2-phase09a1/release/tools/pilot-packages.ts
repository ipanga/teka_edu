/**
 * Phase 09-A.2 RELEASE stream: canonical packages of the frozen pilot candidate, for the LOCAL rehearsal only
 * (rehearse.sh). Never published anywhere but a disposable teka_test_p09a2_* database; nothing pushed or signed for real.
 *
 *   tsx docs/v2-phase09a1/release/tools/pilot-packages.ts --freeze <abs freeze dir> --gate <abs gate.json> --out <abs new dir>
 *
 * Input: <freeze>/inputs/pilot-manifest-09a1.json (27 slots; each slot's `intended.file` is the exact lesson document,
 * re-hashed against `intended.contentSha256`; `audio` = the exact audio bytes, with paths in `files[]`) and the release
 * audio gate output of that freeze (audio_acceptance_gate.py). Illustrations are taken by mediaId@version from the
 * September media root and the owner-preview store manifests (one sha256 per ref, the committed historical pins decide
 * a ref with two byte sets). Every ref is pinned to its sha256; the server's own validator (loadPackage) checks the result.
 *
 * Output (<out> must not exist): packages in the canonical package format the package builder writes
 * (teka-v2-canonical-package/1 + teka-v2-release-media/1; media copied by APFS clone), and plan.json:
 *   eligible/        every audio-eligible slot, lessonKey@1 (supersedes null)           -> must publish
 *   excluded/        the first NOT eligible slot, lessonKey@1                           -> must be refused (audio_not_eligible)
 *   correction/      content-only correction of the target: @2 supersedes @1, same audio, parent summary revised (FICTIF)
 *   rollback-bad/    @3 supersedes @2 with the target's SUPERSEDED (replaced) audio refs -> must be refused (CURRENT gate)
 *   rollback/        @3 supersedes @2 = the @1 content (same one-lesson manifest as correction/)           -> must publish
 * The version numbers are the rehearsal's own (a first release on an empty database); they are not production versions.
 */
import { constants as FSC, copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";
import { canonicalJson } from "../../../../src/server/v2/application/importer";
import { PILOT_AUDIO_MIME, PILOT_ILLUSTRATION_MIME, PILOT_MEDIA_RELEASE_ELIGIBILITY, PILOT_MEDIA_RELEASE_SCHEMA } from "../../../../src/server/v2/pilot/media";
import { mediaRefKey } from "../../../../src/shared/contracts/v2/media";
import { pilotLesson, pilotMediaUses, type PilotLesson } from "../../../../src/shared/contracts/v2/pilot";
import { calendarFacts, historicalRefs, sha256 } from "../../../../scripts/v2/package-builder/lib";
import { digestOf, loadPackage, PACKAGE_SCHEMA } from "../../../../scripts/v2/release-lib";
import { REPO_ROOT } from "../../../../scripts/v2/month";

const SEPT_ROOT = "/Users/Apple/Documents/AppDev/Flutter/teka_edu-evidence/v2-september-2026/media-root";
const PREVIEW_STORE = "/Users/Apple/Documents/AppDev/Flutter/teka_edu-owner-preview/media-store";
/** 07-D.1 corrected editions use 05-B pictures (e.g. MED2-PILOT-ART-DEMO-MS-GROUPING@3) and a candidate media root. */
const EXTRA_ROOTS = [path.join(REPO_ROOT, "content/v2/phase05b/generated"), "/Users/Apple/Documents/AppDev/Flutter/teka_edu-evidence/phase07d1/content/media-root-candidates"];
const EXT_MIME: Record<string, string> = Object.fromEntries([...Object.entries(PILOT_AUDIO_MIME), ...Object.entries(PILOT_ILLUSTRATION_MIME)].map(([m, e]) => [e, m]));

type Asset = Record<string, unknown> & { mediaId: string; version: number; kind: string; sha256: string };
type Slot = {
  slot: string;
  date: string;
  grade: string;
  lessonKey: string;
  intended: { file: string; contentSha256: string; source: string };
  audio: { ref: string; sha256: string }[];
  superseded?: { ref: string; sha256: string }[];
};
type FileRow = { sha256: string; file: string; text: string; durationS: number; fileExists: boolean };
type Gate = { acceptanceStateSha256: string; results: { lesson: string; lessonKey: string; audioEligible: boolean }[] };

const arg = (k: string): string => {
  const i = process.argv.indexOf(k);
  const v = i >= 0 ? process.argv[i + 1] : undefined;
  if (!v || !path.isAbsolute(v)) throw new Error(`${k} <absolute path> required`);
  return v;
};
const readJson = <T>(f: string): T => JSON.parse(readFileSync(f, "utf8")) as T;

/** ref -> candidate entries (with the directory holding `<sha>.<ext>`), from the September root and every preview store manifest. */
function illustrationSources(): Map<string, { a: Asset; dir: string }[]> {
  const out = new Map<string, { a: Asset; dir: string }[]>();
  const add = (dir: string) => {
    const f = path.join(dir, "manifest.json");
    if (!existsSync(f)) return;
    const raw = readJson<{ assets: Asset[] } | Asset[]>(f);
    for (const a of Array.isArray(raw) ? raw : raw.assets) {
      if (a.kind !== "illustration") continue;
      const k = `${a.mediaId}@${a.version}`;
      const list = out.get(k) ?? [];
      if (!list.some((x) => x.a.sha256 === a.sha256)) list.push({ a, dir });
      out.set(k, list);
    }
  };
  add(SEPT_ROOT);
  for (const d of readdirSync(PREVIEW_STORE).sort()) if (/^[0-9a-f]{64}$/.test(d)) add(path.join(PREVIEW_STORE, d));
  for (const d of EXTRA_ROOTS) add(d);
  return out;
}

/** Known audio entries by sha256 (durationMs as recorded where a manifest has the bytes). */
function audioEntries(): Map<string, Asset> {
  const out = new Map<string, Asset>();
  const add = (f: string) => {
    if (!existsSync(f)) return;
    for (const a of readJson<{ assets: Asset[] }>(f).assets) if (a.kind === "audio" && !out.has(a.sha256)) out.set(a.sha256, a);
  };
  add(path.join(SEPT_ROOT, "manifest.json"));
  for (const d of readdirSync(PREVIEW_STORE).sort()) if (/^[0-9a-f]{64}$/.test(d)) add(path.join(PREVIEW_STORE, d, "manifest.json"));
  return out;
}

function lessonOf(file: string): unknown {
  const d = readJson<{ fixture?: unknown; lesson?: unknown }>(file);
  const f = d.fixture as { lesson?: unknown } | string | undefined;
  return typeof f === "object" && f && "lesson" in f ? f.lesson : d.lesson;
}

async function main(): Promise<void> {
  const freeze = arg("--freeze");
  const gateFile = arg("--gate");
  const out = arg("--out");
  if (existsSync(out)) throw new Error("--out exists");
  const manifest = readJson<{ slots: Slot[]; files: FileRow[] }>(path.join(freeze, "inputs", "pilot-manifest-09a1.json"));
  const gate = readJson<Gate>(gateFile);
  const verdict = new Map(gate.results.map((r) => [r.lessonKey, r.audioEligible]));
  const files = new Map(manifest.files.map((f) => [f.sha256, f]));
  const illus = illustrationSources();
  const known = audioEntries();
  const hist = historicalRefs();
  const cal = calendarFacts(REPO_ROOT);

  /** content with every ref pinned; `audioOverride` replaces audio refs (ref key -> {version, sha}) for the rollback-bad case. */
  const pinned = (s: Slot, mutate?: (lesson: Record<string, unknown>) => void, audioOverride?: Map<string, { mediaId: string; version: number; sha256: string }>) => {
    const raw = structuredClone(lessonOf(s.intended.file)) as Record<string, unknown>;
    mutate?.(raw);
    const audio = new Map(s.audio.map((a) => [a.ref, a.sha256]));
    const pin = (v: unknown): unknown => {
      if (Array.isArray(v)) return v.map(pin);
      if (!v || typeof v !== "object") return v;
      const o: Record<string, unknown> = Object.fromEntries(Object.entries(v).map(([k, x]) => [k, pin(x)]));
      if (typeof o.mediaId === "string" && typeof o.version === "number") {
        let key = `${o.mediaId}@${o.version}`;
        const ov = audioOverride?.get(key);
        if (ov) {
          o.version = ov.version;
          key = `${o.mediaId}@${ov.version}`;
        }
        const a = ov?.sha256 ?? audio.get(key);
        if (a) o.sha256 = a;
        else {
          const c = illus.get(key) ?? [];
          const want = hist.pins.get(key);
          const pick = c.length === 1 ? c[0] : c.find((x) => x.a.sha256 === want);
          if (!pick) throw new Error(`${s.slot}: ${key} ${c.length === 0 ? "not found" : "ambiguous"}`);
          o.sha256 = pick.a.sha256;
        }
      }
      return o;
    };
    return pilotLesson.parse(pin(raw));
  };

  /** Writes one package directory; media entries resolved from the frozen files (audio) and the illustration sources. */
  const write = async (name: string, editions: { s: Slot; versionNo: number; supersedes: number | null; content: PilotLesson }[]) => {
    const dir = path.join(out, name);
    mkdirSync(dir, { recursive: true });
    const assets = new Map<string, Asset>();
    for (const e of editions) {
      const acts = new Map(e.content.activities.map((a) => [a.key, a] as const));
      for (const u of pilotMediaUses(e.content)) {
        const key = mediaRefKey(u.ref);
        if (assets.has(key)) continue;
        let src: string;
        let entry: Asset;
        if (u.kind === "audio") {
          const f = files.get(u.ref.sha256);
          const k = known.get(u.ref.sha256);
          src = f?.file ?? "";
          if (!src || !existsSync(src)) {
            // superseded bytes (rollback-bad) may live only in a store: find them by digest
            const where = [SEPT_ROOT, ...readdirSync(PREVIEW_STORE).filter((d) => /^[0-9a-f]{64}$/.test(d)).map((d) => path.join(PREVIEW_STORE, d))]
              .flatMap((d) => ["wav", "mp3"].map((x) => path.join(d, `${u.ref.sha256}.${x}`)))
              .find((p) => existsSync(p));
            if (!where) throw new Error(`${e.s.slot}: audio bytes ${u.ref.sha256.slice(0, 12)} not found`);
            src = where;
          }
          const ext = path.extname(src).slice(1);
          const field = { intro_audio: "introFr", prompt_audio: "promptFr", help_audio: "helpFr", positive_audio: "positiveFr", retry_audio: "retryFr" }[u.role];
          const text = f?.text ?? (k?.transcriptFr as string | undefined) ?? (field ? (acts.get(u.activityKey) as Record<string, unknown> | undefined)?.[field] : undefined);
          entry = {
            mediaId: u.ref.mediaId,
            version: u.ref.version,
            kind: "audio",
            mime: EXT_MIME[ext]!,
            sha256: u.ref.sha256,
            bytes: statSync(src).size,
            releaseEligibility: PILOT_MEDIA_RELEASE_ELIGIBILITY,
            transcriptFr: text,
            durationMs: (k?.durationMs as number | undefined) ?? Math.round((f?.durationS ?? 0) * 1000),
          };
        } else {
          const c = (illus.get(key) ?? []).find((x) => x.a.sha256 === u.ref.sha256)!;
          const { mediaId, version, kind, mime, sha256: digest, bytes, widthPx, heightPx, altFr } = c.a;
          entry = { mediaId, version, kind, mime, sha256: digest, bytes, widthPx, heightPx, altFr, releaseEligibility: PILOT_MEDIA_RELEASE_ELIGIBILITY };
          src = path.join(c.dir, `${u.ref.sha256}.${PILOT_ILLUSTRATION_MIME[c.a.mime as keyof typeof PILOT_ILLUSTRATION_MIME]}`);
        }
        if (sha256(readFileSync(src)) !== u.ref.sha256) throw new Error(`${e.s.slot}: ${key} bytes differ from their digest`);
        const target = path.join(dir, `${u.ref.sha256}.${path.extname(src).slice(1)}`);
        if (!existsSync(target)) copyFileSync(src, target, FSC.COPYFILE_FICLONE);
        assets.set(key, entry);
      }
    }
    const sorted = [...assets.entries()].sort(([x], [y]) => (x < y ? -1 : x > y ? 1 : 0)).map(([, v]) => v);
    writeFileSync(path.join(dir, "manifest.json"), canonicalJson({ schema: PILOT_MEDIA_RELEASE_SCHEMA, assets: sorted }));
    const pkg = {
      schema: PACKAGE_SCHEMA,
      contentOrigin: "canonical",
      sourceReleaseId: cal.sourceReleaseId,
      calendar: { profileId: cal.profileId, versionNo: cal.versionNo },
      editions: editions.map((e) => ({
        lessonKey: e.s.lessonKey,
        versionNo: e.versionNo,
        grade: e.s.grade,
        date: e.s.date,
        slot: 1,
        supersedes: e.supersedes === null ? null : { lessonKey: e.s.lessonKey, versionNo: e.supersedes },
        resumePolicy: e.supersedes === null ? null : "closed",
        contentPin: digestOf(e.content),
        content: e.content,
      })),
    };
    writeFileSync(path.join(dir, "package.json"), canonicalJson(pkg));
    const loaded = await loadPackage(dir); // the server's own validation: schema, pins, normal form, media, bytes
    return { name, editions: editions.map((e) => `${e.s.lessonKey}@${e.versionNo}`), slots: editions.map((e) => e.s.slot), packageSha256: loaded.packageSha256, mediaManifestSha256: loaded.mediaManifestSha256 };
  };

  const slots = manifest.slots.map((s) => {
    if (sha256(readFileSync(s.intended.file)) !== s.intended.contentSha256) throw new Error(`${s.slot}: intended document changed since the freeze`);
    return s;
  });
  const eligible = slots.filter((s) => verdict.get(s.lessonKey) === true);
  const excluded = slots.filter((s) => verdict.get(s.lessonKey) !== true);
  if (eligible.length === 0) throw new Error("no eligible slot");
  // Correction target: an eligible slot of the earliest eligible day, PS first, preferably one with superseded audio.
  const firstDay = eligible.map((s) => s.date).sort()[0]!;
  const day1 = eligible.filter((s) => s.date === firstDay).sort((a, b) => ["PS", "MS", "GS"].indexOf(a.grade) - ["PS", "MS", "GS"].indexOf(b.grade));
  const target = day1.find((s) => (s.superseded ?? []).length > 0) ?? day1[0]!;

  const plan: Record<string, unknown> = { freeze, gate: gateFile, gateSha256: sha256(readFileSync(gateFile)), acceptanceStateSha256: gate.acceptanceStateSha256, target: target.slot, eligibleSlots: eligible.map((s) => s.slot), excludedSlots: excluded.map((s) => s.slot), packages: [] };
  const packages = plan.packages as unknown[];
  packages.push(await write("eligible", eligible.map((s) => ({ s, versionNo: 1, supersedes: null, content: pinned(s) }))));
  if (excluded[0]) packages.push(await write("excluded", [{ s: excluded[0], versionNo: 1, supersedes: null, content: pinned(excluded[0]) }]));
  const revise = (l: Record<string, unknown>) => {
    const t = String(l.parentSummaryFr);
    const add = " Révision de répétition (FICTIVE).";
    l.parentSummaryFr = t.length + add.length <= 400 ? t + add : `${t.slice(0, 400 - add.length).trimEnd()}${add}`;
  };
  packages.push(await write("correction", [{ s: target, versionNo: 2, supersedes: 1, content: pinned(target, revise) }]));
  const sup = target.superseded ?? [];
  if (sup.length > 0) {
    // The replaced (pre-regeneration) bytes of the target, put back: what a careless rollback to an older edition would ship.
    const over = new Map<string, { mediaId: string; version: number; sha256: string }>();
    for (const x of sup) {
      const [mediaId, v] = x.ref.split("@") as [string, string];
      const now = target.audio.find((a) => a.ref.startsWith(`${mediaId}@`));
      if (now) over.set(now.ref, { mediaId, version: Number(v), sha256: x.sha256 });
    }
    if (over.size > 0) packages.push(await write("rollback-bad", [{ s: target, versionNo: 3, supersedes: 2, content: pinned(target, undefined, over) }]));
  }
  packages.push(await write("rollback", [{ s: target, versionNo: 3, supersedes: 2, content: pinned(target) }]));
  writeFileSync(path.join(out, "plan.json"), JSON.stringify(plan, null, 1) + "\n", { flag: "wx" });
  process.stdout.write(`${JSON.stringify({ ok: true, target: target.slot, eligible: eligible.length, excluded: excluded.length, packages: packages.length })}\n`);
}

main().catch((e: unknown) => {
  process.stderr.write(`${JSON.stringify({ ok: false, error: e instanceof Error ? e.message.slice(0, 400) : "error" })}\n`);
  process.exit(1);
});

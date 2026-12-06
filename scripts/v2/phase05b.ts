/**
 * V2 Phase 05-B lesson builder (offline). Builds version 2 editions from the authored overlay in
 * content/v2/phase05b, the pinned runtime prior and the new media manifest. Usage: docs/v2-phase05b/lessons.md.
 *
 *   tsx scripts/v2/phase05b.ts [check | build] [--assets <manifest.json>]
 *
 * `check` writes nothing. `build` writes content/v2/phase05b/generated/lessons.json only, and only when every ref
 * is pinned. Base lessons and the runtime evidence are read, never written. A digest is copied from the runtime
 * prior (unchanged or reused media) or recomputed from the supplied file. File checks (digest, size, header, full
 * sample length) are NOT listening, visual, educator or rights approval. Nothing here approves, releases or publishes.
 */
import { createHash } from "node:crypto";
import { lstatSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { z } from "zod";
import {
  canonicalJson,
  checkPilotPackage,
  PILOT_FIXTURE_SCHEMA,
  PILOT_PACKAGE_SCHEMA,
  pilotContextFromFoundations,
  pilotSourcesFromTexts,
  type PilotAuthoringContext,
} from "../../src/server/v2/pilot/authoring";
import { loadFoundations } from "../../src/server/v2/planning/foundations";
import { mediaId } from "../../src/shared/contracts/v2/media";
import { pilotLesson } from "../../src/shared/contracts/v2/pilot";

export const OVERLAY_PATH = "content/v2/phase05b/editions.json";
export const ART_PATH = "content/v2/phase05b/illustration-requests.json";
export const AUDIO_PATH = "content/v2/phase05b/audio-requests.json";
export const PRIOR_PATH = "docs/v2-phase05/evidence/fixture-edition-use.json";
export const LEGACY_PROVENANCE_PATH = "docs/v2-phase05b/evidence/legacy-audio-provenance.json";
export const MANIFEST_PATH = "content/v2/phase05b/generated/manifest.json";
export const OUTPUT_PATH = "content/v2/phase05b/generated/lessons.json";
const NEW_ILLUSTRATIONS = 6;
const NEW_RECORDINGS = 46;

/** MS 22 (correction B1): choice order and the correct key, from educator-corrections.md. */
const REQUIRED_CHOICES: Record<string, { order: string[]; correctKey: string }> = {
  "LSN2-MS-9022:ms0922-2": { order: ["garcon-arbre", "fille-arbre", "fille-maison", "garcon-maison"], correctKey: "garcon-arbre" },
  "LSN2-MS-9022:ms0922-3": { order: ["fille-arbre", "fille-maison", "garcon-arbre", "garcon-maison"], correctKey: "fille-maison" },
};
const POSITION_LABELS = ["première image", "deuxième image", "troisième image", "quatrième image"];

const PACK_GROUPS = [
  {
    group: "demonstration_leak",
    matches: (r: string) => /^A\d$/.test(r),
    noteFr: "La démonstration ne montre plus une réponse notée.",
    reviewerChecks: ["Voir chaque nouvelle image et chaque image réutilisée.", "Écouter chaque nouvelle introduction en entier."],
  },
  {
    group: "cue_requirement",
    matches: (r: string) => /^(B\d|C-)/.test(r),
    noteFr: "La consigne exige maintenant ce que la leçon annonce.",
    reviewerChecks: [
      "MS 22 : l’action est « courir » dans chaque image ; seuls « qui » et « où » sont testés.",
      "MS 22 : vérifier que les buissons de la nouvelle image ne se lisent pas comme un arbre.",
      "MS 04 : les introductions nomment Nino et Sara ; vérifier les images réutilisées.",
    ],
  },
  {
    group: "adult_led",
    matches: (r: string) => r === "adult-led",
    noteFr: "Activité menée avec un adulte ; l’écran enregistre la participation seulement.",
    reviewerChecks: ["Écouter chaque consigne : longueur, clarté, « J’ai fini ».", "GS 25, activité 3 : vérifier la pause après « parce que… » avant « Ensuite »."],
  },
] as const;

const version = z.number().int().positive();
const hex = z.string().regex(/^[0-9a-f]{64}$/);
const refShape = z.strictObject({ mediaId, version });
const choice = z.strictObject({ key: z.string(), labelFr: z.string(), illustration: refShape });

const overlayDoc = z.strictObject({
  schema: z.literal("teka-v2-phase05b-overlay/1"),
  status: z.literal("authoring_only"),
  editions: z.array(
    z.strictObject({
      lessonId: z.string(),
      version: z.literal(2),
      base: z.string().regex(/^content\/v2\/(pilot\/[a-z0-9-]+|september\/\d{4}-\d{2}-\d{2}\/(PS|MS|GS))\.json$/),
      reasons: z.array(z.string()).min(1),
      leakTerms: z.record(z.string(), z.array(z.string())).optional(),
      activities: z.record(
        z.string(),
        z.strictObject({
          introFr: z.string().optional(),
          promptFr: z.string().optional(),
          helpFr: z.string().optional(),
          positiveFr: z.string().optional(),
          retryFr: z.string().optional(),
          introIllustration: refShape.optional(),
          choices: z.array(choice).optional(),
        }),
      ),
    }),
  ),
});
const artDoc = z.object({
  new: z.array(z.object({ mediaId, version, altFr: z.string(), placements: z.array(z.string()), depicts: z.array(z.string()) })),
  reused: z.array(z.object({ mediaId, version, placements: z.array(z.string()) })),
});
const audioDoc = z.object({ requests: z.array(z.object({ mediaId, version, usedBy: z.array(z.string()), transcriptFr: z.string() })) });
const priorDoc = z.object({
  schema: z.literal("teka-edition-use/1"),
  records: z.array(z.object({ date: z.string(), grade: z.string(), title: z.string(), refs: z.array(z.object({ mediaId, version, sha256: hex, role: z.string() })) })),
});
const assetCommon = {
  mediaId,
  version,
  sha256: hex,
  bytes: z.number().int().positive(),
  releaseEligibility: z.literal("isolated_evaluation_only"),
  /** Recorded as stated by whoever supplied the file; the builder cannot verify it. */
  provenance: z.record(z.string(), z.unknown()),
};
const assetDoc = z.array(
  z.discriminatedUnion("kind", [
    z.strictObject({ ...assetCommon, kind: z.literal("illustration"), mime: z.literal("image/webp"), widthPx: version, heightPx: version, altFr: z.string().min(1) }),
    z.strictObject({ ...assetCommon, kind: z.literal("audio"), mime: z.literal("audio/wav"), transcriptFr: z.string().min(1), durationMs: version }),
  ]),
);
const legacyDoc = z.object({ legacyHashes: version, withProvenance: version, releaseRights: z.literal("pending"), records: z.array(z.object({ sha256: hex })) });

type Ref = { mediaId: string; version: number; sha256?: string };
export type SuppliedAsset = z.output<typeof assetDoc>[number] & { file: string };
export type Phase05bInput = {
  overlay: unknown;
  art: unknown;
  audio: unknown;
  prior: unknown;
  legacyProvenance: unknown;
  /** Base lesson file texts by overlay "base" path. */
  bases: ReadonlyMap<string, string>;
  ctx: PilotAuthoringContext;
  /** Asset manifest (array) plus the bytes of each "<sha256>.<ext>" file beside it; null when not supplied. */
  assets: { manifest: unknown; bytes: ReadonlyMap<string, Uint8Array> } | null;
};

const sha256 = (b: Uint8Array | string) => createHash("sha256").update(b).digest("hex");
const keyOf = (r: { mediaId: string; version: number }) => `${r.mediaId}@${r.version}`;
const isRecord = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === "object" && !Array.isArray(v);

/** Visits every media ref with its path, naming array members by their "key" as the runtime evidence does. */
function walkRefs(value: unknown, at: string[], fn: (ref: Record<string, unknown>, at: string[]) => void): void {
  if (Array.isArray(value)) value.forEach((v, i) => walkRefs(v, [...at, isRecord(v) && typeof v.key === "string" ? v.key : String(i)], fn));
  else if (isRecord(value)) {
    if (Object.hasOwn(value, "mediaId")) fn(value, at);
    else for (const [k, v] of Object.entries(value)) walkRefs(v, [...at, k], fn);
  }
}

const AUDIO_ROLES = [
  ["introFr", "introAudio", "intro_audio"],
  ["promptFr", "promptAudio", "prompt_audio"],
  ["helpFr", "helpAudio", "help_audio"],
  ["positiveFr", "positiveAudio", "positive_audio"],
  ["retryFr", "retryAudio", "retry_audio"],
] as const;

type Activity = Record<string, unknown> & { key: string; params: Record<string, unknown> };
type Lesson = Record<string, unknown> & { titleFr: string; activities: Activity[] };
type Fixture = { grade: string; plannedDate: string; lesson: Lesson };

export const assetFile = (a: { sha256: string; kind: "illustration" | "audio" }) => `${a.sha256}.${a.kind === "audio" ? "wav" : "webp"}`;

const tagAt = (b: Buffer, at: number) => b.toString("latin1", at, at + 4);

/** Container header and pixel size of a WebP; null when it is not one. */
function webpSize(b: Buffer): { widthPx: number; heightPx: number } | null {
  if (b.length < 30 || tagAt(b, 0) !== "RIFF" || tagAt(b, 8) !== "WEBP" || b.readUInt32LE(4) + 8 !== b.length) return null;
  const chunk = tagAt(b, 12);
  if (chunk === "VP8 ") return { widthPx: b.readUInt16LE(26) & 0x3fff, heightPx: b.readUInt16LE(28) & 0x3fff };
  if (chunk === "VP8L") return { widthPx: (b.readUInt32LE(21) & 0x3fff) + 1, heightPx: ((b.readUInt32LE(21) >>> 14) & 0x3fff) + 1 };
  if (chunk === "VP8X") return { widthPx: b.readUIntLE(24, 3) + 1, heightPx: b.readUIntLE(27, 3) + 1 };
  return null;
}

/** Duration of a mono 16-bit 22050 Hz PCM WAV whose chunks are all complete; null otherwise. */
function wavMs(b: Buffer): number | null {
  if (b.length < 44 || tagAt(b, 0) !== "RIFF" || tagAt(b, 8) !== "WAVE" || b.readUInt32LE(4) + 8 !== b.length) return null;
  let format = false;
  let data = 0;
  for (let at = 12; at + 8 <= b.length; ) {
    const size = b.readUInt32LE(at + 4);
    if (at + 8 + size > b.length) return null;
    if (tagAt(b, at) === "fmt " && size >= 16) {
      format = b.readUInt16LE(at + 8) === 1 && b.readUInt16LE(at + 10) === 1 && b.readUInt32LE(at + 12) === 22050 && b.readUInt16LE(at + 22) === 16;
    } else if (tagAt(b, at) === "data") data = size;
    at += 8 + size + (size % 2);
  }
  return format && data > 0 && data % 2 === 0 ? (1000 * data) / 2 / 22050 : null;
}

export function buildPhase05b(input: Phase05bInput) {
  const issues: string[] = [];
  const overlay = overlayDoc.parse(input.overlay);
  const art = artDoc.parse(input.art);
  const audio = audioDoc.parse(input.audio);
  const prior = priorDoc.parse(input.prior);
  const legacy = legacyDoc.parse(input.legacyProvenance);
  if (legacy.records.length !== legacy.legacyHashes || legacy.withProvenance !== legacy.legacyHashes) issues.push("legacy_provenance_incomplete");

  // Highest version already taken, and every runtime pin. One (mediaId, version) must mean one digest.
  const taken = new Map<string, number>();
  const take = (id: string, v: number) => taken.set(id, Math.max(taken.get(id) ?? 0, v));
  const runtime = new Map<string, string>();
  const latest = new Map<string, Ref>();
  for (const record of prior.records) {
    for (const r of record.refs) {
      take(r.mediaId, r.version);
      if ((runtime.get(keyOf(r)) ?? r.sha256) !== r.sha256) issues.push(`prior_digest_conflict:${keyOf(r)}`);
      runtime.set(keyOf(r), r.sha256);
      if (r.version >= (latest.get(r.mediaId)?.version ?? 0)) latest.set(r.mediaId, { mediaId: r.mediaId, version: r.version, sha256: r.sha256 });
    }
  }
  const fixtures = new Map<string, Fixture>();
  for (const [file, text] of input.bases) {
    const json = JSON.parse(text) as Record<string, unknown>;
    const fixture = (json.fixture === PILOT_FIXTURE_SCHEMA ? json : json.fixture) as Fixture;
    fixtures.set(file, fixture);
    walkRefs(fixture.lesson, [], (r) => take(String(r.mediaId), Number(r.version)));
  }

  // New versions: exactly the next free one, never a version the runtime or a source already uses.
  if (art.new.length !== NEW_ILLUSTRATIONS || audio.requests.length !== NEW_RECORDINGS) issues.push(`request_count:${art.new.length}+${audio.requests.length}`);
  const requested = [...art.new, ...audio.requests];
  const pending = new Set<string>();
  for (const r of requested) {
    const next = (taken.get(r.mediaId) ?? 0) + 1;
    if (r.version !== next) issues.push(`version_not_next:${keyOf(r)}:expected_${next}`);
    if (pending.has(keyOf(r))) issues.push(`duplicate_request:${keyOf(r)}`);
    pending.add(keyOf(r));
  }

  // Supplied files: exact request match, digest, size, container. No statement about content, rights or approval.
  const supplied = new Map<string, SuppliedAsset>();
  if (input.assets) {
    const known = new Set(runtime.values());
    const digests = new Set<string>();
    for (const a of assetDoc.parse(input.assets.manifest)) {
      const key = keyOf(a);
      const file = assetFile(a);
      const raw = input.assets.bytes.get(file);
      const bytes = raw && Buffer.from(raw);
      const picture = a.kind === "illustration" ? art.new.find((r) => keyOf(r) === key) : undefined;
      const recording = a.kind === "audio" ? audio.requests.find((r) => keyOf(r) === key) : undefined;
      let problem: string | null = null;
      if (!picture && !recording) problem = "asset_not_requested";
      else if (supplied.has(key)) problem = "asset_duplicate";
      else if (a.kind === "illustration" && picture?.altFr !== a.altFr) problem = "asset_alt_mismatch";
      else if (a.kind === "audio" && recording?.transcriptFr !== a.transcriptFr) problem = "asset_transcript_mismatch";
      else if (!bytes) problem = "asset_file_missing";
      else if (bytes.length !== a.bytes) problem = "asset_size_mismatch";
      else if (sha256(bytes) !== a.sha256) problem = "asset_digest_mismatch";
      else if (a.kind === "illustration") {
        const size = webpSize(bytes);
        if (!size) problem = "asset_not_webp";
        else if (size.widthPx !== a.widthPx || size.heightPx !== a.heightPx) problem = "asset_dimensions_mismatch";
      } else {
        const ms = wavMs(bytes);
        if (ms === null) problem = "asset_not_pcm_wav";
        else if (Math.abs(ms - a.durationMs) > 1) problem = "asset_duration_mismatch";
      }
      if (!problem && known.has(a.sha256)) problem = "asset_bytes_equal_runtime_media";
      if (!problem && digests.has(a.sha256)) problem = "asset_bytes_repeated";
      if (problem) issues.push(`${problem}:${key}`);
      else {
        supplied.set(key, { ...a, file });
        digests.add(a.sha256);
      }
    }
    for (const r of requested) if (!supplied.has(keyOf(r))) issues.push(`asset_not_supplied:${keyOf(r)}`);
  }

  const used = new Set<string>();
  const placed = new Set<string>();
  const editions = overlay.editions.flatMap((edition) => {
    const at = (s: string) => issues.push(`${edition.lessonId}:${s}`);
    const text = input.bases.get(edition.base);
    const fixture = fixtures.get(edition.base);
    if (text === undefined || !fixture) {
      at("base_missing");
      return [];
    }
    const record = prior.records.find((r) => r.date === fixture.plannedDate && r.grade === fixture.grade);
    if (!record || record.title !== fixture.lesson.titleFr) {
      at("runtime_prior_missing_or_other_title");
      return [];
    }
    const priorByRole = new Map(record.refs.map((r) => [r.role, r]));

    // Version 1 as the runtime holds it: the source text with the runtime's versions and digests.
    const lesson = structuredClone(fixture.lesson);
    for (const activity of lesson.activities) {
      walkRefs(activity, ["activities", activity.key], (ref, p) => {
        const hit = priorByRole.get(p.join(" · "));
        if (!hit || hit.mediaId !== ref.mediaId) at(`runtime_pin_missing:${p.join(".")}`);
        else Object.assign(ref, { version: hit.version, sha256: hit.sha256 });
      });
    }

    const toPlace = (activity: string, role: string, ref: Ref): Ref => {
      const tag = `${fixture.grade}:${activity}:${role}`;
      const key = keyOf(ref);
      placed.add(`${key}|${tag}`);
      if (pending.has(key)) {
        used.add(`${key}|${tag}`);
        const file = supplied.get(key);
        return file ? { mediaId: ref.mediaId, version: ref.version, sha256: file.sha256 } : { mediaId: ref.mediaId, version: ref.version };
      }
      const digest = runtime.get(key);
      if (!digest || latest.get(ref.mediaId)?.version !== ref.version) at(`reused_ref_not_latest_runtime_pin:${tag}:${key}`);
      return digest ? { mediaId: ref.mediaId, version: ref.version, sha256: digest } : { mediaId: ref.mediaId, version: ref.version };
    };

    for (const [activityKey, change] of Object.entries(edition.activities)) {
      const activity = lesson.activities.find((a) => a.key === activityKey);
      if (!activity) {
        at(`unknown_activity:${activityKey}`);
        continue;
      }
      for (const [field, slot, role] of AUDIO_ROLES) {
        const next = change[field];
        if (next === undefined) continue;
        if (next === activity[field]) at(`text_unchanged:${activityKey}:${field}`);
        activity[field] = next;
        const tag = `${fixture.grade}:${activityKey}:${role}`;
        const request = audio.requests.find((r) => r.usedBy.includes(tag));
        const current = activity[slot] as Ref | undefined;
        if (!request || request.mediaId !== current?.mediaId) at(`recording_not_requested:${tag}`);
        else {
          if (request.transcriptFr !== next) at(`transcript_mismatch:${tag}`);
          activity[slot] = toPlace(activityKey, role, { mediaId: request.mediaId, version: request.version });
        }
      }
      if (change.introIllustration) activity.introIllustration = toPlace(activityKey, "intro_illustration", change.introIllustration);
      if (change.choices) {
        const before = new Map((activity.params.choices as { key: string; illustration: Ref }[]).map((c) => [c.key, c.illustration]));
        activity.params.choices = change.choices.map((c) => {
          const old = before.get(c.key);
          // A kept picture keeps its runtime pin; only an added or replaced one is placed anew.
          return { ...c, illustration: old?.mediaId === c.illustration.mediaId ? old : toPlace(activityKey, `choice:${c.key}`, c.illustration) };
        });
      }
    }

    // A demonstration must not name what is scored.
    for (const [activityKey, terms] of Object.entries(edition.leakTerms ?? {})) {
      const intro = lesson.activities.find((a) => a.key === activityKey)?.introFr;
      if (typeof intro !== "string") at(`leak_check_without_intro:${activityKey}`);
      else for (const t of terms) if (new RegExp(`(?<!\\p{L})${t}(?!\\p{L})`, "iu").test(intro)) at(`leak_term_in_intro:${activityKey}:${t}`);
    }

    // MS 22: choice order, labels by position and the correct key.
    for (const activity of lesson.activities) {
      const required = REQUIRED_CHOICES[`${edition.lessonId}:${activity.key}`];
      if (!required) continue;
      const choices = activity.params.choices as { key: string; labelFr: string }[];
      if (choices.map((c) => c.key).join() !== required.order.join()) at(`choice_order:${activity.key}`);
      if (choices.some((c, i) => c.labelFr !== POSITION_LABELS[i])) at(`choice_labels_not_positional:${activity.key}`);
      if (activity.params.correctKey !== required.correctKey) at(`correct_key:${activity.key}`);
    }

    const waiting: string[] = [];
    walkRefs(lesson, [], (ref) => {
      if (ref.sha256 === undefined) waiting.push(keyOf(ref as Ref));
    });
    const runnable = waiting.length === 0;

    // The shared pilot contract: on the pinned lesson when complete, else on an unpinned copy.
    const candidate = structuredClone(lesson);
    if (!runnable) walkRefs(candidate, [], (ref) => delete ref.sha256);
    const fixtureOut = {
      fixture: PILOT_FIXTURE_SCHEMA,
      provisional: true,
      grade: fixture.grade,
      plannedDate: fixture.plannedDate,
      mediaPinning: runnable ? "pinned" : "unpinned",
      lesson: candidate,
    };
    const source = "content/v2/pilot/phase05b-candidate.json";
    const checked = checkPilotPackage(
      pilotSourcesFromTexts(
        {
          schema: PILOT_PACKAGE_SCHEMA,
          releaseId: input.ctx.release.releaseId,
          contentOrigin: "test_fixture",
          calendar: { id: input.ctx.calendar.id, version: input.ctx.calendar.version },
          scope: { grades: [fixture.grade], month: fixture.plannedDate.slice(0, 7), versionsPerGrade: { min: 1, max: 1 }, kinds: [] },
          mediaRequests: null,
          mediaIndex: null,
          versions: [{ lessonId: edition.lessonId, version: edition.version, source }],
        },
        { [source]: JSON.stringify(fixtureOut) },
      ),
      input.ctx,
    );
    for (const i of checked.issues) at(`contract:${i}`);
    if (runnable) {
      const parsed = pilotLesson.safeParse(lesson);
      if (!parsed.success || canonicalJson(parsed.data) !== canonicalJson(lesson)) at("lesson_not_in_normal_form");
    }

    return [
      {
        lessonId: edition.lessonId,
        version: edition.version,
        grade: fixture.grade,
        plannedDate: fixture.plannedDate,
        reasons: edition.reasons,
        correctedActivities: Object.keys(edition.activities),
        base: { path: edition.base, sha256: sha256(text) },
        pendingMedia: [...new Set(waiting)].sort(),
        contentSha256: runnable ? sha256(canonicalJson(lesson)) : null,
        humanReview: { decision: "pending", reviewer: null, reviewedOn: null },
        lesson,
        fixture: runnable ? fixtureOut : null,
      },
    ];
  });

  // Requests and edits agree both ways.
  for (const r of art.new) {
    for (const p of r.placements) if (!used.has(`${keyOf(r)}|${p}`)) issues.push(`request_unused:${keyOf(r)}:${p}`);
  }
  for (const r of audio.requests) {
    for (const p of r.usedBy) if (!used.has(`${keyOf(r)}|${p}`)) issues.push(`request_unused:${keyOf(r)}:${p}`);
  }
  for (const r of art.reused) {
    for (const p of r.placements) if (!placed.has(`${keyOf(r)}|${p}`)) issues.push(`reuse_unused:${keyOf(r)}:${p}`);
  }
  for (const u of used) {
    const [key, tag] = u.split("|") as [string, string];
    if (!requested.some((r) => keyOf(r) === key && ("placements" in r ? r.placements : r.usedBy).includes(tag))) issues.push(`placement_not_declared:${key}:${tag}`);
  }

  const waiting = new Set(editions.flatMap((e) => e.pendingMedia));
  const packNotes = PACK_GROUPS.map(({ matches, ...group }) => ({
    ...group,
    lessons: editions
      .filter((e) => e.reasons.some(matches))
      .map((e) => ({ lessonId: e.lessonId, grade: e.grade, plannedDate: e.plannedDate, reasons: e.reasons, activities: e.correctedActivities })),
  }));
  return {
    ok: issues.length === 0,
    issues,
    output: {
      schema: "teka-v2-phase05b-lessons/1",
      status: "authoring_only",
      release: "none",
      priorEvidence: PRIOR_PATH,
      mediaStatus: waiting.size === 0 ? "bytes_hashed_not_approved" : "pending_media",
      pendingMedia: [...waiting].sort(),
      review: {
        automatedChecks: "digest, size, container header, picture dimensions, complete PCM sample length, request text",
        listening: "not_performed",
        educator: "pending",
        rights: "pending",
      },
      legacyAudioProvenance: { evidence: LEGACY_PROVENANCE_PATH, records: legacy.records.length, withProvenance: legacy.withProvenance, releaseRights: legacy.releaseRights },
      packNotes,
      suppliedAssets: [...supplied.values()],
      editions,
    },
  };
}

const readText = (root: string, rel: string) => readFileSync(path.join(root, rel), "utf8");
const readJson = (root: string, rel: string) => JSON.parse(readText(root, rel)) as unknown;

/** Reads the manifest and the "<sha256>.<ext>" files beside it; symlinks and non-files are left out. */
function readAssets(manifestPath: string): NonNullable<Phase05bInput["assets"]> {
  const manifest = JSON.parse(readFileSync(manifestPath, "utf8")) as unknown;
  const bytes = new Map<string, Uint8Array>();
  for (const a of assetDoc.parse(manifest)) {
    const file = assetFile(a);
    const full = path.join(path.dirname(manifestPath), file);
    if (lstatSync(full, { throwIfNoEntry: false })?.isFile()) bytes.set(file, readFileSync(full));
  }
  return { manifest, bytes };
}

export function loadPhase05bInput(root: string, manifestPath: string | null = null): Phase05bInput {
  const overlay = readJson(root, OVERLAY_PATH);
  return {
    overlay,
    art: readJson(root, ART_PATH),
    audio: readJson(root, AUDIO_PATH),
    prior: readJson(root, PRIOR_PATH),
    legacyProvenance: readJson(root, LEGACY_PROVENANCE_PATH),
    bases: new Map(overlayDoc.parse(overlay).editions.map((e) => [e.base, readText(root, e.base)])),
    ctx: pilotContextFromFoundations(loadFoundations(root)),
    assets: manifestPath === null ? null : readAssets(manifestPath),
  };
}

function main(argv: readonly string[]): number {
  const [command = "check", flag, manifest, ...rest] = argv;
  if ((command !== "check" && command !== "build") || rest.length > 0 || (flag !== undefined && (flag !== "--assets" || !manifest))) {
    throw new Error("usage: phase05b.ts [check | build] [--assets <manifest.json>]");
  }
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
  const result = buildPhase05b(loadPhase05bInput(root, manifest ? path.resolve(manifest) : null));
  const { editions, pendingMedia, suppliedAssets } = result.output;
  console.info(`[v2-phase05b] ${command}: ${result.ok ? "OK" : "FAILED"}; editions: ${editions.length}; supplied files: ${suppliedAssets.length}; pending media: ${pendingMedia.length}; release: none; human review: pending`);
  for (const i of result.issues) console.error(`  - ${i}`);
  if (!result.ok) return 1;
  if (command === "build") {
    if (pendingMedia.length > 0) {
      console.error(`  - build_refused:unpinned_media (supply --assets ${MANIFEST_PATH})`);
      return 1;
    }
    mkdirSync(path.join(root, path.dirname(OUTPUT_PATH)), { recursive: true });
    writeFileSync(path.join(root, OUTPUT_PATH), `${JSON.stringify(result.output, null, 2)}\n`);
    console.info(`[v2-phase05b] wrote ${OUTPUT_PATH}`);
  }
  return 0;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    process.exitCode = main(process.argv.slice(2));
  } catch (e: unknown) {
    console.error(`[v2-phase05b] failed: ${e instanceof Error ? e.message : "unknown error"}`);
    process.exitCode = 2;
  }
}

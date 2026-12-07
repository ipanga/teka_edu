/**
 * TEKA-V2 sound-asset registry (docs/v2-phase06/SOUND-REGISTRY.md): one entry per distinct audio file (SHA-256), with
 * its pedagogical category, French text, source kind (pinned Piper voice, human recording, licensed file, or an
 * unconfirmed legacy origin), measured bytes/duration, provenance, licence-evidence pointer, review gates carried over
 * ONLY from exact-hash decisions, and every lesson usage. Requests for sounds that must be recorded (phonemes, minimal
 * pairs, real instrument/animal sounds) live next to the files they will replace.
 *
 * Contract only: no I/O. The registry approves nothing; release, rights and educational approval stay "none" and the
 * human gates (French listening, educator, supervised child tests) are only ever copied from the owner's exports.
 */
import { z } from "zod";

export const SOUND_REGISTRY_SCHEMA = "teka-v2-sound-registry/1" as const;
export const SOUND_RECORDINGS_SCHEMA = "teka-v2-sound-recordings/1" as const;

/** The ten pedagogical categories (owner rule 2026-12-06, docs/v2-phase06/AUDIO-SOUND-CATEGORIES.md, extended). */
export const SOUND_CATEGORIES = [
  "instruction", // spoken instruction / narration
  "feedback", // feedback / encouragement
  "vocabulary", // a target word the child must recognise
  "letter_name", // « A », « emme »: the NAME of a letter
  "phoneme", // the sound itself: [s:], [ʃ:], [m:], /p/
  "syllable", // a word cut into oral syllables
  "minimal_pair", // words that differ by one sound (/b/–/p/, poisson/poussin)
  "onomatopoeia", // a voice imitating (« boum », « cui-cui »)
  "animal_environmental", // a REAL animal or environmental sound
  "musical_object", // a REAL instrument / object sound
] as const;
export type SoundCategory = (typeof SOUND_CATEGORIES)[number];
/** Categories whose pedagogical objective a synthetic voice cannot carry: only a recording (or licensed file) fits. */
export const RECORDING_ONLY_CATEGORIES: readonly SoundCategory[] = ["phoneme", "animal_environmental", "musical_object"];

export const SOUND_SOURCE_KINDS = ["piper-tts", "recording-needed", "recorded", "licensed", "unconfirmed"] as const;
export const SOUND_ROLES = ["INTRO", "PROMPT", "HELP", "POS", "RETRY", "TUTORIAL", "OTHER"] as const;
export const GATE_NAMES = ["listening", "educator", "childPS", "childMS", "childGS"] as const;
export const GATE_STATES = ["todo", "ok", "revise", "refuse"] as const;
export const DECISION_STATUSES = ["pending", "accepted", "regenerate", "rejected"] as const;
export const REQUEST_EFFECTS = ["blocks_item", "owner_decision", "upgrade"] as const;
/** Automatic text detection of the review hub (build-review-hub.py audio_categories), kept for its 187-clip queue. */
export const AUTO_DETECTIONS = ["instruction", "syllables", "onomatopoeia", "phoneme", "letter"] as const;

const sha256 = z.string().regex(/^[0-9a-f]{64}$/);
const soundId = z.string().regex(/^SND-[0-9A-F]{10}$/);
const soundRef = z.string().regex(/^SND-[0-9A-F]{10}@[1-9][0-9]*$/);
const targetId = z.string().regex(/^REQ-[A-Z0-9]+(?:-[A-Z0-9]+)*$/);
const yearMonth = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/);
const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
/** "<root alias>:<relative path>", e.g. "evidence:v2-october-2026/audio-ws/out/october-audio.json" or "repo:docs/…". */
const pointer = z.string().regex(/^(repo|evidence|main|input):[^\s]+$/);
const grade = z.enum(["PS", "MS", "GS"]);

export const soundGate = z.strictObject({
  state: z.enum(GATE_STATES),
  by: z.string().max(200),
  on: z.string().max(40),
  note: z.string().max(4000),
  source: pointer,
});
export type SoundGate = z.infer<typeof soundGate>;

export const soundDecision = z.strictObject({
  status: z.enum(DECISION_STATUSES),
  at: z.string().max(40),
  note: z.string().max(4000),
  source: pointer,
});
export type SoundDecision = z.infer<typeof soundDecision>;

export const soundUsage = z.strictObject({
  month: yearMonth,
  date: isoDate.nullable(),
  grade: grade.nullable(),
  lessonId: z.string().max(40).nullable(),
  activityKey: z.string().max(60).nullable(),
  role: z.enum(SOUND_ROLES),
  objectiveId: z.string().max(40).nullable(),
  mediaRef: z.string().max(60),
  /** Lesson-level decision bound to the exact lesson file (lesson:<id>:<sha16>); NOT a listening approval. */
  lessonDecision: z.enum(DECISION_STATUSES).nullable(),
});
export type SoundUsage = z.infer<typeof soundUsage>;

export const soundSynthesis = z.strictObject({
  engine: z.literal("piper"),
  engineVersion: z.string().max(20).nullable(),
  voice: z.string().max(80),
  voiceModelSha256: sha256.nullable(),
  voiceConfigSha256: sha256.nullable(),
  lengthScale: z.number().positive().nullable(),
  noiseScale: z.number().nonnegative().nullable(),
  noiseWScale: z.number().nonnegative().nullable(),
  /** True when a setting comes from the producing tool's constants rather than a per-clip record. */
  settingsFromTool: z.boolean(),
});

export const soundFlag = z.strictObject({
  code: z.enum([
    "tts_phoneme_standin", // TTS says « sss » / « ch » where the child must hear the phoneme
    "tts_real_sound_standin", // TTS names or imitates a real sound whose quality is the objective (grave/aigu…)
    "needs_sound_asset", // listed in a month's needs-sound-asset.tsv
    "listening_required", // sensitive speech (syllables, onomatopoeia, letters, minimal pairs): listen before use
    "transcript_mismatch", // the same bytes carry different transcripts in two packages
    "duration_mismatch", // measured duration differs from the manifest by more than 20 ms
  ]),
  detail: z.string().max(400),
});
export type SoundFlag = z.infer<typeof soundFlag>;

export const soundAsset = z.strictObject({
  ref: soundRef,
  soundId,
  version: z.number().int().positive(),
  sha256,
  bytes: z.number().int().positive(),
  durationMs: z.number().int().nonnegative(),
  format: z.strictObject({
    container: z.enum(["wav", "mp3"]),
    sampleRate: z.number().int().positive(),
    channels: z.number().int().positive(),
    bitsPerSample: z.number().int().positive().nullable(),
  }),
  category: z.enum(SOUND_CATEGORIES),
  tags: z.array(z.enum(SOUND_CATEGORIES)),
  autoDetected: z.array(z.enum(AUTO_DETECTIONS)),
  /** In the review hub's priority-1 sound-sensitive queue (same rule as build-review-hub.py). */
  soundSensitive: z.boolean(),
  textFr: z.string().max(2000).nullable(),
  descriptionFr: z.string().max(400).nullable(),
  sourceKind: z.enum(SOUND_SOURCE_KINDS),
  synthesis: soundSynthesis.nullable(),
  provenance: z.strictObject({
    record: pointer.nullable(),
    tool: pointer.nullable(),
    note: z.string().max(400).nullable(),
  }),
  licensing: z.strictObject({
    status: z.enum(["pending", "documented"]),
    label: z.string().max(200),
    evidence: pointer,
  }),
  review: z.strictObject({
    decision: soundDecision.nullable(),
    gates: z.strictObject(Object.fromEntries(GATE_NAMES.map((g) => [g, soundGate.nullable()])) as Record<(typeof GATE_NAMES)[number], z.ZodNullable<typeof soundGate>>),
    history: z.array(soundDecision),
  }),
  mediaRefs: z.array(z.string().max(60)).min(1),
  months: z.array(yearMonth),
  usages: z.array(soundUsage),
  inUse: z.boolean(),
  flags: z.array(soundFlag),
  recordingRequests: z.array(targetId),
  /** For recorded / licensed files: the request they fulfil. */
  fulfils: targetId.nullable(),
});
export type SoundAsset = z.infer<typeof soundAsset>;

export const recordingNeed = z.strictObject({
  source: pointer,
  slot: z.string().max(40),
  activityKey: z.string().max(60),
  role: z.string().max(20),
  spec: z.string().max(600),
});

export const recordingRequest = z.strictObject({
  id: targetId,
  category: z.enum(SOUND_CATEGORIES),
  labelFr: z.string().max(200),
  recordFr: z.string().max(600),
  targetDurationMs: z.strictObject({ min: z.number().int().positive(), max: z.number().int().positive() }),
  effect: z.enum(REQUEST_EFFECTS),
  needs: z.array(recordingNeed),
  /** TTS (or unconfirmed) files this recording will replace or accompany. */
  standIns: z.array(soundRef),
  usages: z.array(z.strictObject({ month: yearMonth, date: isoDate.nullable(), grade: grade.nullable(), lessonId: z.string().max(40).nullable(), activityKey: z.string().max(60).nullable(), objectiveId: z.string().max(40).nullable() })),
  fulfilledBy: z.array(soundRef),
  status: z.enum(["requested", "candidate_received"]),
});
export type RecordingRequest = z.infer<typeof recordingRequest>;

export const soundRegistry = z.strictObject({
  schema: z.literal(SOUND_REGISTRY_SCHEMA),
  inputs: z.array(z.strictObject({ label: z.string().max(200), sha256 })),
  months: z.array(yearMonth),
  releaseApproval: z.literal("none"),
  rightsApproval: z.literal("none"),
  educationalApproval: z.literal("none"),
  counts: z.record(z.string(), z.number().int().nonnegative()),
  byCategory: z.record(z.enum(SOUND_CATEGORIES), z.number().int().nonnegative()),
  byMonth: z.record(yearMonth, z.number().int().nonnegative()),
  assets: z.array(soundAsset),
  requests: z.array(recordingRequest),
  warnings: z.array(z.string().max(600)),
});
export type SoundRegistry = z.infer<typeof soundRegistry>;

/** Optional input for human recordings / licensed files once they exist (none on 2026-12-07). */
export const soundRecordingsInput = z.strictObject({
  schema: z.literal(SOUND_RECORDINGS_SCHEMA),
  files: z.array(
    z.strictObject({
      path: z.string().min(1).max(1024),
      sha256,
      fulfils: targetId,
      sourceKind: z.enum(["recorded", "licensed"]),
      descriptionFr: z.string().max(400),
      licence: z.strictObject({ label: z.string().max(200), evidence: z.string().min(1).max(1024) }),
      producedBy: z.string().max(200),
    }),
  ),
});
export type SoundRecordingsInput = z.infer<typeof soundRecordingsInput>;

/**
 * Sound-registry assembly (pure, deterministic). Input: normalised packages (one row per media reference with its
 * SHA-256), measured files, lesson usages, synthesis provenance, decision exports, needs rows, recordings and the
 * append-only id lock. Output: the registry (validated by the zod contract), the new lock and the TSV view.
 *
 * Identity. A "sound" is a logical utterance (soundId = digest of its exact French text, or of the recording request it
 * fulfils); each distinct file of that sound is a VERSION. soundId@version is bound to one SHA-256 forever by the lock
 * (docs/v2-phase06/sound-registry/sound-ids.lock.tsv): changed bytes always get a new version, an id is never reused.
 * Identical bytes are one entry with all their media references and usages.
 */
import { createHash } from "node:crypto";
import {
  GATE_NAMES,
  SOUND_CATEGORIES,
  SOUND_REGISTRY_SCHEMA,
  soundRegistry,
  type RecordingRequest,
  type SoundAsset,
  type SoundCategory,
  type SoundDecision,
  type SoundFlag,
  type SoundGate,
  type SoundRegistry,
  type SoundUsage,
} from "../../../src/shared/contracts/v2/sound-registry";
import { classify, phonemeTargets, realSoundStandIn, recordingTarget, SOUND_SENSITIVE, targetsForNeed } from "./classify";

export type GateName = (typeof GATE_NAMES)[number];
export type AudioFormat = SoundAsset["format"];

/** One media reference of one package (a month media root or the September consolidated catalog). */
export type PackageRef = {
  sha256: string;
  mediaRef: string; // "MED2-…@<version>"
  month: string; // "YYYY-MM" of the package
  transcriptFr: string | null;
  manifestDurationMs: number | null;
};

export type MeasuredFile = { sha256: string; bytes: number; durationMs: number; format: AudioFormat };

export type UsageIn = Omit<SoundUsage, "lessonDecision"> & { sha256: string; lessonKey: string | null };

export type ProvenanceIn = {
  record: string | null;
  tool: string | null;
  note: string | null;
  synthesis: SoundAsset["synthesis"];
};

export type DecisionsIn = {
  decisions: Map<string, SoundDecision[]>;
  gates: Map<string, Partial<Record<GateName, SoundGate[]>>>;
  /** "lesson:<lessonId>:<sha16>" → latest decision. */
  lessons: Map<string, { status: SoundDecision["status"]; at: string }>;
};

export type NeedRow = { source: string; month: string; slot: string; activityKey: string; role: string; kind: string; spec: string };

export type RecordingFileIn = {
  sha256: string;
  fulfils: string;
  sourceKind: "recorded" | "licensed";
  descriptionFr: string;
  licenceLabel: string;
  licenceEvidence: string;
  producedBy: string;
};

export type LockRow = { sha256: string; soundId: string; version: number };

export type BuildInput = {
  inputs: { label: string; sha256: string }[];
  months: string[];
  packages: PackageRef[];
  files: Map<string, MeasuredFile>;
  usages: UsageIn[];
  provenance: Map<string, ProvenanceIn>;
  decisions: DecisionsIn;
  needs: NeedRow[];
  recordings: RecordingFileIn[];
  lock: LockRow[];
};

export type BuildOutput = { registry: SoundRegistry; lock: LockRow[]; tsv: string; warnings: string[] };

const LICENCE_EVIDENCE = "repo:docs/v2-phase05/rights-and-capacity.md";
const EFFECT_RANK = { upgrade: 0, owner_decision: 1, blocks_item: 2 } as const;
type Effect = keyof typeof EFFECT_RANK;

const hex = (s: string) => createHash("sha256").update(s, "utf8").digest("hex");
export const normalizeText = (t: string) => t.normalize("NFC").replace(/\s+/gu, " ").trim();
export function soundIdFor(key: { text?: string | null; target?: string; sha256: string }): string {
  const basis = key.target ? `target\n${key.target}` : key.text ? `speech\n${normalizeText(key.text)}` : `bytes\n${key.sha256}`;
  return "SND-" + hex(basis).slice(0, 10).toUpperCase();
}

export function roleFromMediaId(mediaRef: string): SoundUsage["role"] {
  const m = /-(INTRO|PROMPT|HELP|POS|RETRY)@/.exec(mediaRef);
  if (m) return m[1] as SoundUsage["role"];
  return /TUTO/.test(mediaRef) ? "TUTORIAL" : "OTHER";
}

function needEffect(n: NeedRow): Effect {
  if (/upgrade|guided only|guided practice|ambience|low level/i.test(n.spec)) return "upgrade";
  return n.kind === "phoneme" ? "blocks_item" : "owner_decision";
}

const ROLE_OF_NEED: Record<string, SoundUsage["role"]> = { intro: "INTRO", prompt: "PROMPT", help: "HELP" };

/** Usages a needs row points to: one slot/activity/role, or every PROMPT of an objective for "ALL/<grade>". */
export function usagesForNeed(n: NeedRow, usages: readonly UsageIn[]): UsageIn[] {
  const [when, grade] = n.slot.split("/");
  if (when === "ALL" || n.role === "objective") {
    return usages.filter((u) => u.month === n.month && u.grade === grade && u.objectiveId === n.activityKey && u.role === "PROMPT");
  }
  const role = ROLE_OF_NEED[n.role.toLowerCase()];
  return usages.filter((u) => u.date === when && u.grade === grade && u.activityKey === n.activityKey && u.role === role);
}

function latestGate(entries: SoundGate[] | undefined): SoundGate | null {
  if (!entries?.length) return null;
  const real = entries.filter((g) => g.state !== "todo");
  const pool = real.length ? real : entries;
  return [...pool].sort((a, b) => (a.on < b.on ? -1 : a.on > b.on ? 1 : 0)).at(-1) ?? null;
}

function latestDecision(list: SoundDecision[]): SoundDecision | null {
  const real = list.filter((d) => d.status !== "pending");
  return [...real].sort((a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : 0)).at(-1) ?? null;
}

const cmp = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
const uniqSorted = <T extends string>(xs: Iterable<T>) => [...new Set(xs)].sort(cmp);

export function buildRegistry(input: BuildInput): BuildOutput {
  const warnings: string[] = [];

  /* -------- group package references by bytes */
  type Group = { sha: string; refs: Set<string>; months: Set<string>; texts: Set<string>; manifestMs: Set<number> };
  const groups = new Map<string, Group>();
  const shaOfRef = new Map<string, string>();
  for (const p of input.packages) {
    const g = groups.get(p.sha256) ?? { sha: p.sha256, refs: new Set(), months: new Set(), texts: new Set(), manifestMs: new Set() };
    groups.set(p.sha256, g);
    g.refs.add(p.mediaRef);
    if (p.transcriptFr) g.texts.add(normalizeText(p.transcriptFr));
    if (p.manifestDurationMs != null) g.manifestMs.add(p.manifestDurationMs);
    const prev = shaOfRef.get(p.mediaRef);
    if (prev && prev !== p.sha256) warnings.push(`media reference ${p.mediaRef} names two different files (${prev.slice(0, 12)}…, ${p.sha256.slice(0, 12)}…)`);
    shaOfRef.set(p.mediaRef, p.sha256);
  }
  for (const r of input.recordings) {
    if (groups.has(r.sha256)) throw new Error(`recording ${r.sha256} is also a package file`);
    groups.set(r.sha256, { sha: r.sha256, refs: new Set(), months: new Set(), texts: new Set(), manifestMs: new Set() });
  }
  const recordingBySha = new Map(input.recordings.map((r) => [r.sha256, r]));

  const usagesBySha = new Map<string, UsageIn[]>();
  for (const u of input.usages) {
    if (!groups.has(u.sha256)) throw new Error(`usage of unknown file ${u.sha256} (${u.mediaRef})`);
    const list = usagesBySha.get(u.sha256) ?? [];
    list.push(u);
    usagesBySha.set(u.sha256, list);
  }
  for (const [sha, list] of usagesBySha) for (const u of list) groups.get(sha)!.months.add(u.month);
  for (const p of input.packages) if (!usagesBySha.has(p.sha256)) groups.get(p.sha256)!.months.add(p.month);

  /* -------- needs rows → usages → targets */
  type Req = { effect: Effect; needs: RecordingRequest["needs"]; standIns: Set<string>; usages: Map<string, RecordingRequest["usages"][number]>; fulfilledBy: Set<string> };
  const requests = new Map<string, Req>();
  const reqOf = (id: string): Req => {
    const r = requests.get(id) ?? { effect: "upgrade", needs: [], standIns: new Set(), usages: new Map(), fulfilledBy: new Set() };
    requests.set(id, r);
    return r;
  };
  const bump = (r: Req, e: Effect) => {
    if (EFFECT_RANK[e] > EFFECT_RANK[r.effect]) r.effect = e;
  };
  const addReqUsage = (r: Req, u: UsageIn) => {
    const key = [u.month, u.date, u.grade, u.lessonId, u.activityKey].join("|");
    r.usages.set(key, { month: u.month, date: u.date, grade: u.grade, lessonId: u.lessonId, activityKey: u.activityKey, objectiveId: u.objectiveId });
  };
  const shaTargets = new Map<string, Set<string>>();
  const shaFlags = new Map<string, SoundFlag[]>();
  const phonemeNeedSha = new Set<string>();
  const unmatchedCategory = new Map<string, SoundCategory>();
  const unmatchedSpec = new Map<string, string>();
  const flag = (sha: string, f: SoundFlag) => {
    const list = shaFlags.get(sha) ?? [];
    if (!list.some((x) => x.code === f.code && x.detail === f.detail)) list.push(f);
    shaFlags.set(sha, list);
  };
  for (const n of input.needs) {
    let targets = targetsForNeed(n.spec);
    if (!targets.length) {
      const id = "REQ-UNMATCHED-" + hex(n.spec).slice(0, 8).toUpperCase();
      unmatchedCategory.set(id, n.kind === "phoneme" ? "phoneme" : "animal_environmental");
      unmatchedSpec.set(id, n.spec);
      warnings.push(`needs row ${n.slot} ${n.activityKey} matches no recording target; listed as ${id}`);
      targets = [id];
    }
    const linked = usagesForNeed(n, input.usages);
    if (!linked.length) warnings.push(`needs row ${n.slot} ${n.activityKey} ${n.role} matches no lesson usage`);
    for (const t of targets) {
      const r = reqOf(t);
      bump(r, needEffect(n));
      r.needs.push({ source: n.source, slot: n.slot, activityKey: n.activityKey, role: n.role, spec: n.spec });
      for (const u of linked) {
        addReqUsage(r, u);
        r.standIns.add(u.sha256);
        (shaTargets.get(u.sha256) ?? shaTargets.set(u.sha256, new Set()).get(u.sha256)!).add(t);
      }
    }
    for (const u of linked) {
      flag(u.sha256, { code: "needs_sound_asset", detail: `${n.source.split("/").slice(-3).join("/")}: ${n.slot} ${n.activityKey} ${n.role}` });
      if (n.kind === "phoneme") phonemeNeedSha.add(u.sha256);
    }
  }

  /* -------- per-file classification, flags, provenance, review */
  const draft: (Omit<SoundAsset, "ref" | "soundId" | "version" | "recordingRequests"> & { _soundId: string; _order: string })[] = [];
  for (const g of [...groups.values()].sort((a, b) => cmp(a.sha, b.sha))) {
    const file = input.files.get(g.sha);
    if (!file) throw new Error(`no measured bytes for ${g.sha}`);
    const usages = (usagesBySha.get(g.sha) ?? []).slice().sort((a, b) => cmp([a.month, a.date ?? "", a.grade ?? "", a.activityKey ?? "", a.role, a.mediaRef].join("|"), [b.month, b.date ?? "", b.grade ?? "", b.activityKey ?? "", b.role, b.mediaRef].join("|")));
    const refs = uniqSorted(g.refs);
    const texts = uniqSorted(g.texts);
    const rec = recordingBySha.get(g.sha);
    if (texts.length > 1) flag(g.sha, { code: "transcript_mismatch", detail: `${texts.length} transcripts for the same bytes` });
    for (const ms of g.manifestMs)
      if (Math.abs(ms - file.durationMs) > 20) flag(g.sha, { code: "duration_mismatch", detail: `manifest ${ms} ms, measured ${file.durationMs} ms` });
    const roles = usages.length ? uniqSorted(usages.map((u) => u.role)) : uniqSorted(refs.map(roleFromMediaId));
    const objectives = uniqSorted(usages.map((u) => u.objectiveId).filter((o): o is string => !!o));
    let category: SoundCategory, tags: SoundCategory[], auto: SoundAsset["autoDetected"];
    if (rec) {
      const t = recordingTarget(rec.fulfils);
      category = t?.category ?? unmatchedCategory.get(rec.fulfils) ?? "animal_environmental";
      tags = [category];
      auto = [];
    } else {
      ({ category, tags, auto } = classify({ texts, roles, objectiveIds: objectives, phonemeNeed: phonemeNeedSha.has(g.sha) }));
    }
    const sensitive = auto.some((a) => SOUND_SENSITIVE.has(a));
    const prov = input.provenance.get(g.sha);
    const sourceKind: SoundAsset["sourceKind"] = rec ? rec.sourceKind : prov?.synthesis ? "piper-tts" : "unconfirmed";

    if (!rec) {
      const text = texts.join(" ");
      const phon = phonemeTargets(text);
      if (phon.length) {
        flag(g.sha, { code: "tts_phoneme_standin", detail: `${sourceKind} voice says ${phon.join(", ")} where the child must hear the isolated sound` });
        for (const t of phon) {
          const r = reqOf(t);
          bump(r, "blocks_item");
          r.standIns.add(g.sha);
          usages.forEach((u) => addReqUsage(r, u));
          (shaTargets.get(g.sha) ?? shaTargets.set(g.sha, new Set()).get(g.sha)!).add(t);
        }
      }
      const real = realSoundStandIn(text, objectives);
      if (real) {
        flag(g.sha, { code: "tts_real_sound_standin", detail: real.reason });
        for (const t of real.targets) {
          const r = reqOf(t);
          bump(r, "blocks_item");
          r.standIns.add(g.sha);
          usages.forEach((u) => addReqUsage(r, u));
          (shaTargets.get(g.sha) ?? shaTargets.set(g.sha, new Set()).get(g.sha)!).add(t);
        }
      }
      if (sensitive || tags.includes("minimal_pair") || tags.includes("letter_name"))
        flag(g.sha, { code: "listening_required", detail: `sensitive speech (${tags.filter((t) => t !== "instruction" && t !== "feedback").join(", ")}): a qualified French listener must hear it in context` });
    } else {
      reqOf(rec.fulfils).fulfilledBy.add(g.sha);
    }

    const history = (input.decisions.decisions.get(g.sha) ?? []).slice().sort((a, b) => cmp(a.at + a.source, b.at + b.source));
    const gatesIn = input.decisions.gates.get(g.sha) ?? {};
    const gates = Object.fromEntries(GATE_NAMES.map((n) => [n, latestGate(gatesIn[n])])) as SoundAsset["review"]["gates"];
    const first = usages[0];
    draft.push({
      _soundId: rec ? soundIdFor({ target: rec.fulfils, sha256: g.sha }) : soundIdFor({ text: texts[0] ?? null, sha256: g.sha }),
      _order: [first?.month ?? [...g.months].sort()[0] ?? "9999-99", first?.date ?? "9999-99-99", refs[0] ?? "", g.sha].join("|"),
      sha256: g.sha,
      bytes: file.bytes,
      durationMs: file.durationMs,
      format: file.format,
      category,
      tags,
      autoDetected: auto,
      soundSensitive: sensitive,
      textFr: rec ? null : texts[0] ?? null,
      descriptionFr: rec ? rec.descriptionFr : null,
      sourceKind,
      synthesis: rec ? null : prov?.synthesis ?? null,
      provenance: rec
        ? { record: null, tool: null, note: `produced by ${rec.producedBy}` }
        : { record: prov?.record ?? null, tool: prov?.tool ?? null, note: prov?.note ?? "not found in the checked synthesis receipts: exact source unconfirmed" },
      licensing: rec
        ? { status: "documented", label: rec.licenceLabel, evidence: rec.licenceEvidence }
        : sourceKind === "piper-tts"
          ? { status: "pending", label: "Voix synthétique Piper (SIWIS + Hi-Fi TTS 92) : droits de publication en attente", evidence: LICENCE_EVIDENCE }
          : { status: "pending", label: "Audio existant, source exacte non confirmée", evidence: LICENCE_EVIDENCE },
      review: { decision: latestDecision(history), gates, history },
      mediaRefs: refs.length ? refs : [`recording:${g.sha.slice(0, 16)}`],
      months: uniqSorted(g.months),
      usages: usages.map(({ sha256: _s, lessonKey, ...u }) => ({ ...u, lessonDecision: lessonKey ? input.decisions.lessons.get(lessonKey)?.status ?? null : null })),
      inUse: usages.length > 0,
      flags: (shaFlags.get(g.sha) ?? []).slice().sort((a, b) => cmp(a.code + a.detail, b.code + b.detail)),
      fulfils: rec ? rec.fulfils : null,
    });
  }

  /* -------- ids and versions (append-only lock) */
  const lockBySha = new Map(input.lock.map((l) => [l.sha256, l]));
  const seenRef = new Set<string>();
  for (const l of input.lock) {
    const ref = `${l.soundId}@${l.version}`;
    if (seenRef.has(ref)) throw new Error(`lock reuses ${ref}`);
    seenRef.add(ref);
  }
  const maxVersion = new Map<string, number>();
  for (const l of input.lock) maxVersion.set(l.soundId, Math.max(maxVersion.get(l.soundId) ?? 0, l.version));
  const newLock = [...input.lock];
  for (const d of [...draft].sort((a, b) => cmp(a._soundId + "|" + a._order, b._soundId + "|" + b._order))) {
    const locked = lockBySha.get(d.sha256);
    if (locked) {
      if (locked.soundId !== d._soundId) warnings.push(`${d.sha256.slice(0, 12)}… keeps its locked id ${locked.soundId} (its text now hashes to ${d._soundId})`);
      continue;
    }
    const v = (maxVersion.get(d._soundId) ?? 0) + 1;
    maxVersion.set(d._soundId, v);
    const row = { sha256: d.sha256, soundId: d._soundId, version: v };
    newLock.push(row);
    lockBySha.set(d.sha256, row);
  }
  newLock.sort((a, b) => cmp(a.soundId, b.soundId) || a.version - b.version);
  const refOf = (sha: string) => {
    const l = lockBySha.get(sha)!;
    return `${l.soundId}@${l.version}`;
  };

  const assets: SoundAsset[] = draft
    .map(({ _soundId: _x, _order: _y, ...d }) => {
      const l = lockBySha.get(d.sha256)!;
      return { ref: `${l.soundId}@${l.version}`, soundId: l.soundId, version: l.version, ...d, recordingRequests: uniqSorted(shaTargets.get(d.sha256) ?? []) };
    })
    .sort((a, b) => cmp(a.soundId, b.soundId) || a.version - b.version);

  /* -------- requests */
  const reqList: RecordingRequest[] = [...requests.entries()]
    .sort(([a], [b]) => cmp(a, b))
    .map(([id, r]) => {
      const t = recordingTarget(id);
      return {
        id,
        category: t?.category ?? unmatchedCategory.get(id) ?? "animal_environmental",
        labelFr: t?.labelFr ?? `À préciser : ${unmatchedSpec.get(id) ?? id}`.slice(0, 200),
        recordFr: t?.recordFr ?? (unmatchedSpec.get(id) ?? "À préciser par l’owner.").slice(0, 600),
        targetDurationMs: t?.durationMs ?? { min: 1000, max: 3000 },
        effect: r.effect,
        needs: r.needs.slice().sort((a, b) => cmp(a.source + a.slot + a.activityKey + a.role, b.source + b.slot + b.activityKey + b.role)),
        standIns: uniqSorted([...r.standIns].filter((s) => !recordingBySha.has(s)).map(refOf)),
        usages: [...r.usages.entries()].sort(([a], [b]) => cmp(a, b)).map(([, u]) => u),
        fulfilledBy: uniqSorted([...r.fulfilledBy].map(refOf)),
        status: r.fulfilledBy.size ? "candidate_received" : "requested",
      };
    });

  /* -------- counts */
  const byCategory = Object.fromEntries(SOUND_CATEGORIES.map((c) => [c, assets.filter((a) => a.category === c).length])) as SoundRegistry["byCategory"];
  const byMonth = Object.fromEntries(input.months.map((m) => [m, assets.filter((a) => a.months.includes(m)).length]));
  const counts: Record<string, number> = {
    files: assets.length,
    inUse: assets.filter((a) => a.inUse).length,
    notInUse: assets.filter((a) => !a.inUse).length,
    mediaRefs: assets.reduce((n, a) => n + a.mediaRefs.length, 0),
    usages: assets.reduce((n, a) => n + a.usages.length, 0),
    sharedAcrossMonths: assets.filter((a) => a.months.length > 1).length,
    soundSensitive: assets.filter((a) => a.soundSensitive).length,
    piperTts: assets.filter((a) => a.sourceKind === "piper-tts").length,
    unconfirmed: assets.filter((a) => a.sourceKind === "unconfirmed").length,
    recorded: assets.filter((a) => a.sourceKind === "recorded").length,
    licensed: assets.filter((a) => a.sourceKind === "licensed").length,
    flaggedStandIns: assets.filter((a) => a.flags.some((f) => f.code === "tts_phoneme_standin" || f.code === "tts_real_sound_standin" || f.code === "needs_sound_asset")).length,
    listeningRequired: assets.filter((a) => a.flags.some((f) => f.code === "listening_required")).length,
    withDecision: assets.filter((a) => a.review.decision).length,
    listeningOk: assets.filter((a) => a.review.gates.listening?.state === "ok").length,
    educatorOk: assets.filter((a) => a.review.gates.educator?.state === "ok").length,
    recordingRequests: reqList.length,
    recordingRequestsBlocking: reqList.filter((r) => r.effect === "blocks_item").length,
  };

  const registry = soundRegistry.parse({
    schema: SOUND_REGISTRY_SCHEMA,
    inputs: input.inputs.slice().sort((a, b) => cmp(a.label, b.label)),
    months: input.months,
    releaseApproval: "none",
    rightsApproval: "none",
    educationalApproval: "none",
    counts,
    byCategory,
    byMonth,
    assets,
    requests: reqList,
    warnings: uniqSorted(warnings),
  });
  return { registry, lock: newLock, tsv: registryTsv(registry), warnings: registry.warnings };
}

/* ------------------------------------------------------------------ TSV views */

const cell = (v: string | number | null | undefined) => String(v ?? "").replace(/[\t\r\n]+/gu, " ");

export const TSV_COLUMNS = [
  "ref", "sha256", "bytes", "durationMs", "category", "tags", "sourceKind", "voice", "lengthScale", "months", "uses", "firstUse",
  "flags", "recordingRequests", "decision", "listening", "educator", "mediaRefs", "textFr",
] as const;

export function registryTsv(r: SoundRegistry): string {
  const rows = r.assets.map((a) => {
    const first = a.usages[0];
    return [
      a.ref, a.sha256, a.bytes, a.durationMs, a.category, a.tags.join(","), a.sourceKind, a.synthesis?.voice ?? "", a.synthesis?.lengthScale ?? "",
      a.months.join(","), a.usages.length, first ? `${first.date ?? first.month} ${first.grade ?? ""} ${first.activityKey ?? ""} ${first.role}`.trim() : "",
      uniqSorted(a.flags.map((f) => f.code)).join(","), a.recordingRequests.join(","), a.review.decision?.status ?? "", a.review.gates.listening?.state ?? "",
      a.review.gates.educator?.state ?? "", a.mediaRefs.join(","), a.textFr ?? a.descriptionFr ?? "",
    ].map(cell).join("\t");
  });
  return [TSV_COLUMNS.join("\t"), ...rows].join("\n") + "\n";
}

export const LOCK_HEADER = "sha256\tsoundId\tversion";
export function lockTsv(rows: readonly LockRow[]): string {
  return [LOCK_HEADER, ...rows.map((l) => `${l.sha256}\t${l.soundId}\t${l.version}`)].join("\n") + "\n";
}
export function parseLock(text: string): LockRow[] {
  const lines = text.split("\n").filter((l) => l.trim());
  if (lines[0] !== LOCK_HEADER) throw new Error("unexpected lock header");
  return lines.slice(1).map((l) => {
    const [sha256, soundId, version] = l.split("\t");
    if (!sha256 || !/^[0-9a-f]{64}$/.test(sha256) || !soundId || !/^SND-[0-9A-F]{10}$/.test(soundId) || !/^[1-9][0-9]*$/.test(version ?? "")) throw new Error(`bad lock row: ${l}`);
    return { sha256, soundId, version: Number(version) };
  });
}

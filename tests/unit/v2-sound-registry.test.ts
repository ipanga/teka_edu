/**
 * Sound-asset registry (scripts/v2/sound-registry*): classification, recording targets, measurement, identity/version
 * lock, deduplication, exact-hash review carry-over, and the January extension path. Synthetic bytes only; the real
 * build needs the evidence folder and is checked with `tsx scripts/v2/sound-registry.ts --check`.
 */
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { soundRegistry } from "../../src/shared/contracts/v2/sound-registry";
import { collect, parseArgs } from "../../scripts/v2/sound-registry";
import { buildRegistry, lockTsv, parseLock, soundIdFor, usagesForNeed, type BuildInput, type MeasuredFile, type UsageIn } from "../../scripts/v2/sound-registry/build";
import { autoDetect, autoDetectAll, classify, minimalPairIn, phonemeTargets, realSoundStandIn, RECORDING_TARGETS, targetsForNeed } from "../../scripts/v2/sound-registry/classify";
import { emptyDecisions, measure, mergeDecisions, mp3Info, parseNeeds, sha256Of, wavInfo } from "../../scripts/v2/sound-registry/io";

const ROOT = path.resolve(import.meta.dirname, "../..");

function wav(ms: number, seed = 0, rate = 22050): Buffer {
  const n = Math.round((rate * ms) / 1000);
  const b = Buffer.alloc(44 + n * 2);
  b.write("RIFF", 0, "ascii");
  b.writeUInt32LE(36 + n * 2, 4);
  b.write("WAVEfmt ", 8, "ascii");
  b.writeUInt32LE(16, 16);
  b.writeUInt16LE(1, 20);
  b.writeUInt16LE(1, 22);
  b.writeUInt32LE(rate, 24);
  b.writeUInt32LE(rate * 2, 28);
  b.writeUInt16LE(2, 32);
  b.writeUInt16LE(16, 34);
  b.write("data", 36, "ascii");
  b.writeUInt32LE(n * 2, 40);
  if (n) b.writeInt16LE(seed % 30000, 44);
  return b;
}

const fileOf = (buf: Buffer): MeasuredFile => ({ sha256: sha256Of(buf), bytes: buf.length, ...wavInfo(buf) });
const SHA = (c: string) => c.repeat(64);

function baseInput(): BuildInput {
  return { inputs: [], months: ["2026-10", "2026-11"], packages: [], files: new Map(), usages: [], provenance: new Map(), decisions: emptyDecisions(), needs: [], recordings: [], lock: [] };
}

function usage(sha: string, over: Partial<UsageIn> = {}): UsageIn {
  return { sha256: sha, month: "2026-10", date: "2026-10-12", grade: "GS", lessonId: "LSN2-GS-1012", activityKey: "gs1012-1", role: "PROMPT", objectiveId: "LAN.VOC.GS.01", mediaRef: "MED2-OCT-V-GS-1012-1-PROMPT@1", lessonKey: null, ...over };
}

describe("review-hub detection port", () => {
  it("detects phonemes, onomatopoeia, syllables and letters like build-review-hub.py", () => {
    expect(autoDetect("Quel nom commence par le son « sss », comme « sac » ?")).toEqual(["phoneme"]);
    expect(autoDetect("« ch » fait « chut », comme quand on demande le silence.")).toEqual(["onomatopoeia", "phoneme"]);
    expect(autoDetect("Écoute : « boum, boum ».")).toEqual(["onomatopoeia"]);
    expect(autoDetect("« Mer-ci » : deux tapes.")).toEqual(["syllables"]);
    expect(autoDetect("Touche la lettre A.")).toEqual(["letter"]);
    expect(autoDetect("Fais-le avec moi.")).toEqual(["instruction"]);
    // Python's \b is Unicode-aware: « étapes » is not « tapes ».
    expect(autoDetect("Les étapes du jardin.")).toEqual(["instruction"]);
    expect(autoDetectAll(["Touche la lettre A.", "Bonjour."])).toEqual(["letter"]);
  });
});

describe("pedagogical category", () => {
  it("applies the precedence phoneme > minimal pair > letter > syllable > onomatopoeia > vocabulary > feedback > instruction", () => {
    expect(classify({ texts: ["Oui : « sandales » commence par « sss »."], roles: ["POS"], objectiveIds: ["LAN.PHON.GS.01"], phonemeNeed: false })).toMatchObject({ category: "phoneme", tags: ["phoneme", "feedback"] });
    expect(classify({ texts: ["Écoute : « poisson », « poussin »."], roles: ["INTRO"], objectiveIds: ["LAN.ARTIC.GS.01"], phonemeNeed: false }).category).toBe("minimal_pair");
    expect(classify({ texts: ["Touche le seau."], roles: ["PROMPT"], objectiveIds: ["LAN.VOC.PS.01"], phonemeNeed: false }).category).toBe("vocabulary");
    expect(classify({ texts: ["Touche le seau."], roles: ["PROMPT"], objectiveIds: ["MAT.CARD.PS.01"], phonemeNeed: false }).category).toBe("instruction");
    expect(classify({ texts: ["Pas encore. Regarde bien."], roles: ["RETRY"], objectiveIds: [], phonemeNeed: false }).category).toBe("feedback");
    expect(classify({ texts: ["Regarde bien."], roles: ["INTRO"], objectiveIds: [], phonemeNeed: true }).category).toBe("minimal_pair");
  });

  it("finds near-identical word pairs only", () => {
    expect(minimalPairIn("Écoute : poisson, poussin. Ce n’est pas le même mot.")).toEqual(["poisson", "poussin"]);
    expect(minimalPairIn("Écoute bien : « les bols », « les balles ».")).toEqual(["les bols", "les balles"]);
    expect(minimalPairIn("Écoute : tortue, pantalon, bol.")).toBeNull();
    expect(minimalPairIn("« boum, boum »")).toBeNull();
  });
});

describe("recording targets", () => {
  it("matches every committed October and November needs-sound-asset.tsv row", () => {
    for (const m of ["october", "november"]) {
      const rows = parseNeeds(readFileSync(path.join(ROOT, `docs/v2-${m}/media/needs-sound-asset.tsv`), "utf8"), m, "2026-10");
      expect(rows.length).toBeGreaterThan(0);
      for (const r of rows) expect(targetsForNeed(r.spec), `${r.slot} ${r.activityKey}`).not.toEqual([]);
    }
  });

  it("keeps the [b]/[p] pairs and the ambience exclusive", () => {
    expect(targetsForNeed("Human recording contrasting « balle » and « pomme » ([b] vs [p] onset), whole words only")).toEqual(["REQ-PAIR-BALLE-POMME"]);
    expect(targetsForNeed("Human recording of the model words « balle », « bébé », « bateau » with a clear initial [b]")).toEqual(["REQ-PAIR-B-MODELES"]);
    expect(targetsForNeed("Morning courtyard ambience: hen clucking, goat bleat, bird song, 6–8 s")).toEqual(["REQ-AMB-COUR"]);
    expect(targetsForNeed("Real tam-tam hit and bell ring, AB sequence")).toEqual(["REQ-INST-TAMTAM", "REQ-INST-CLOCHE"]);
  });

  it("flags TTS stand-ins for phonemes and for real-sound qualities", () => {
    expect(phonemeTargets("« sss » siffle, « ch » fait « chut », « mmm », « fff »")).toEqual(["REQ-PHON-CH", "REQ-PHON-F", "REQ-PHON-M", "REQ-PHON-S"]);
    expect(realSoundStandIn("« boum » est un son grave, « ding » est un son aigu.", ["ART.SND.GS.01"])?.targets).toEqual(["REQ-INST-CLOCHE", "REQ-INST-SIFFLET", "REQ-INST-TAMTAM"]);
    expect(realSoundStandIn("« boum » est un son grave.", ["LAN.VOC.GS.01"])).toBeNull();
    expect(realSoundStandIn("Écoute le son du tambour.", [])?.targets).toEqual(["REQ-INST-TAMTAM"]);
    expect(realSoundStandIn("Le tam-tam fait « boum ».", ["ART.SND.MS.01"])).toBeNull();
    expect(new Set(RECORDING_TARGETS.map((t) => t.id)).size).toBe(RECORDING_TARGETS.length);
  });
});

describe("measurement", () => {
  it("reads WAV duration and format", () => {
    expect(wavInfo(wav(1500))).toEqual({ durationMs: 1500, format: { container: "wav", sampleRate: 22050, channels: 1, bitsPerSample: 16 } });
  });

  it("walks MPEG-1 layer III frames", () => {
    // 128 kbps, 44.1 kHz, mono: 417-byte frames of 1152 samples.
    const frame = Buffer.alloc(417);
    frame.writeUInt32BE(0xfffb90c0, 0);
    const buf = Buffer.concat(Array.from({ length: 38 }, () => frame));
    const info = mp3Info(buf);
    expect(info.format).toEqual({ container: "mp3", sampleRate: 44100, channels: 1, bitsPerSample: null });
    expect(info.durationMs).toBe(Math.round((38 * 1152 * 1000) / 44100));
  });
});

describe("registry assembly", () => {
  const a = wav(1000, 1), b = wav(1200, 2), c = wav(900, 3);
  const A = fileOf(a), B = fileOf(b), C = fileOf(c);
  const TEXT = "Touche l’image où Sara ratisse la terre.";

  function input(): BuildInput {
    const i = baseInput();
    i.files = new Map([[A.sha256, A], [B.sha256, B], [C.sha256, C]]);
    i.packages = [
      { sha256: A.sha256, mediaRef: "MED2-OCT-V-GS-1001-1-PROMPT@1", month: "2026-10", transcriptFr: TEXT, manifestDurationMs: 1000 },
      // Same bytes reused by November: one entry, two references.
      { sha256: A.sha256, mediaRef: "MED2-NOV-V-GS-1102-1-PROMPT@1", month: "2026-11", transcriptFr: TEXT, manifestDurationMs: 1000 },
      // Same text, other bytes (e.g. regenerated): same sound, next version.
      { sha256: B.sha256, mediaRef: "MED2-NOV-V-GS-1103-1-PROMPT@1", month: "2026-11", transcriptFr: TEXT, manifestDurationMs: 1300 },
      { sha256: C.sha256, mediaRef: "MED2-NOV-V-GS-1104-1-INTRO@1", month: "2026-11", transcriptFr: "Quel nom commence par le son « sss » ?", manifestDurationMs: 900 },
    ];
    i.usages = [
      usage(A.sha256, { mediaRef: "MED2-OCT-V-GS-1001-1-PROMPT@1", date: "2026-10-01", lessonKey: "lesson:LSN2-GS-1001:0123456789abcdef" }),
      usage(A.sha256, { month: "2026-11", date: "2026-11-02", mediaRef: "MED2-NOV-V-GS-1102-1-PROMPT@1", activityKey: "gs1102-1" }),
      usage(B.sha256, { month: "2026-11", date: "2026-11-03", mediaRef: "MED2-NOV-V-GS-1103-1-PROMPT@1", activityKey: "gs1103-1" }),
      usage(C.sha256, { month: "2026-11", date: "2026-11-04", mediaRef: "MED2-NOV-V-GS-1104-1-INTRO@1", activityKey: "gs1104-1", role: "INTRO", objectiveId: "LAN.PHON.GS.01" }),
    ];
    i.needs = [{ source: "repo:docs/v2-november/media/needs-sound-asset.tsv", month: "2026-11", slot: "2026-11-04/GS", activityKey: "gs1104-1", role: "intro", kind: "phoneme", spec: "Human recording of the model words « balle », « bébé », « bateau »" }];
    return i;
  }

  it("deduplicates identical bytes, versions changed bytes and validates against the contract", () => {
    const out = buildRegistry(input());
    expect(() => soundRegistry.parse(out.registry)).not.toThrow();
    expect(out.registry.assets).toHaveLength(3);
    const ea = out.registry.assets.find((x) => x.sha256 === A.sha256)!;
    const eb = out.registry.assets.find((x) => x.sha256 === B.sha256)!;
    expect(ea.mediaRefs).toEqual(["MED2-NOV-V-GS-1102-1-PROMPT@1", "MED2-OCT-V-GS-1001-1-PROMPT@1"]);
    expect(ea.usages).toHaveLength(2);
    expect(ea.months).toEqual(["2026-10", "2026-11"]);
    expect(ea.soundId).toBe(eb.soundId);
    expect([ea.version, eb.version]).toEqual([1, 2]);
    expect(ea.soundId).toBe(soundIdFor({ text: TEXT, sha256: A.sha256 }));
    expect(eb.flags.map((f) => f.code)).toContain("duration_mismatch");
    expect(ea.sourceKind).toBe("unconfirmed");
  });

  it("turns phoneme stand-ins and needs rows into recording requests, never into accepted entries", () => {
    const out = buildRegistry(input());
    const ec = out.registry.assets.find((x) => x.sha256 === C.sha256)!;
    expect(ec.category).toBe("phoneme");
    expect(ec.flags.map((f) => f.code)).toEqual(["listening_required", "needs_sound_asset", "tts_phoneme_standin"]);
    expect(ec.recordingRequests).toEqual(["REQ-PAIR-B-MODELES", "REQ-PHON-S"]);
    expect(ec.review.decision).toBeNull();
    const req = out.registry.requests.find((r) => r.id === "REQ-PHON-S")!;
    expect(req).toMatchObject({ effect: "blocks_item", status: "requested", standIns: [ec.ref] });
    expect(out.registry.requests.find((r) => r.id === "REQ-PAIR-B-MODELES")?.needs).toHaveLength(1);
  });

  it("is idempotent and never reassigns a locked id", () => {
    const first = buildRegistry(input());
    const again = buildRegistry({ ...input(), lock: parseLock(lockTsv(first.lock)) });
    expect(again.tsv).toBe(first.tsv);
    expect(lockTsv(again.lock)).toBe(lockTsv(first.lock));
    // A regenerated file for the same text gets version 3; the old versions keep their refs even when absent.
    const d = wav(1100, 4), D = fileOf(d);
    const next = input();
    next.packages = next.packages.filter((p) => p.sha256 !== B.sha256).concat({ sha256: D.sha256, mediaRef: "MED2-NOV-V-GS-1103-1-PROMPT@2", month: "2026-11", transcriptFr: TEXT, manifestDurationMs: 1100 });
    next.usages = next.usages.filter((u) => u.sha256 !== B.sha256);
    next.files.set(D.sha256, D);
    next.lock = first.lock;
    const third = buildRegistry(next);
    expect(third.registry.assets.find((x) => x.sha256 === D.sha256)?.version).toBe(3);
    expect(third.lock.find((l) => l.sha256 === B.sha256)?.version).toBe(2);
    expect(() => parseLock(lockTsv([...first.lock, { ...first.lock[0]!, sha256: SHA("e") }]))).not.toThrow();
    expect(() => buildRegistry({ ...input(), lock: [...first.lock, { ...first.lock[0]!, sha256: SHA("e") }] })).toThrow(/reuses/);
  });

  it("carries review decisions and gates only for the exact hash, and lesson decisions only for the exact lesson file", () => {
    const i = input();
    mergeDecisions(i.decisions, {
      schema: "teka-media-validation/1",
      records: [{ sha256: A.sha256, status: "accepted", updatedAt: "2026-12-06T21:00:00Z" }],
      gates: [{ sha256: A.sha256, gates: { listening: { state: "ok", by: "Valery", on: "2026-12-06" }, educator: { state: "todo" }, GS: { state: "ok", by: "Valery", on: "2026-12-06" } } }],
    }, "evidence:decisions/a.json");
    mergeDecisions(i.decisions, { schema: "teka-v2-december-review-decisions/1", decisions: { "lesson:LSN2-GS-1001:0123456789abcdef": { v: "accept", at: "2026-12-06T21:03:27Z" }, [`audio:${B.sha256}`]: { v: "redo", at: "2026-12-06T21:04:00Z" } } }, "evidence:decisions/b.json");
    const out = buildRegistry(i);
    const ea = out.registry.assets.find((x) => x.sha256 === A.sha256)!;
    expect(ea.review.decision?.status).toBe("accepted");
    expect(ea.review.gates.listening).toMatchObject({ state: "ok", by: "Valery" });
    expect(ea.review.gates.educator).toMatchObject({ state: "todo" });
    expect(ea.review.gates.childGS?.state).toBe("ok");
    expect(ea.usages.find((u) => u.month === "2026-10")?.lessonDecision).toBe("accepted");
    expect(ea.usages.find((u) => u.month === "2026-11")?.lessonDecision).toBeNull();
    // The same text in other bytes inherits nothing.
    const eb = out.registry.assets.find((x) => x.sha256 === B.sha256)!;
    expect(eb.review.decision?.status).toBe("regenerate");
    expect(eb.review.gates.listening).toBeNull();
    expect(out.registry.counts.listeningOk).toBe(1);
    expect(() => mergeDecisions(emptyDecisions(), { schema: "other" }, "x")).toThrow(/unknown/);
  });

  it("registers a recorded file against its request", () => {
    const r = wav(1500, 9), R = fileOf(r);
    const i = input();
    i.files.set(R.sha256, R);
    i.recordings = [{ sha256: R.sha256, fulfils: "REQ-PHON-S", sourceKind: "recorded", descriptionFr: "[s:] tenu, prise 2", licenceLabel: "Consentement écrit de l’enregistreur", licenceEvidence: "input:consent.pdf", producedBy: "équipe Teka" }];
    const out = buildRegistry(i);
    const er = out.registry.assets.find((x) => x.sha256 === R.sha256)!;
    expect(er).toMatchObject({ sourceKind: "recorded", category: "phoneme", fulfils: "REQ-PHON-S", textFr: null, recordingRequests: [] });
    expect(out.registry.requests.find((q) => q.id === "REQ-PHON-S")).toMatchObject({ status: "candidate_received", fulfilledBy: [er.ref] });
  });

  it("links an objective-wide needs row to every PROMPT of that objective in the month", () => {
    const us = [usage(SHA("a"), { month: "2026-11", objectiveId: "ART.SND.GS.01" }), usage(SHA("b"), { month: "2026-11", objectiveId: "ART.SND.GS.01", role: "HELP" }), usage(SHA("c"), { month: "2026-10", objectiveId: "ART.SND.GS.01" })];
    const n = { source: "repo:x", month: "2026-11", slot: "ALL/GS", activityKey: "ART.SND.GS.01", role: "objective", kind: "environmental", spec: "contrasting qualities" };
    expect(usagesForNeed(n, us).map((u) => u.sha256)).toEqual([SHA("a")]);
  });
});

describe("January by one --month argument", () => {
  it("reads a new month root and the synthesis records stored next to it", () => {
    const dir = mkdtempSync(path.join(tmpdir(), "teka-sound-registry-"));
    const root = path.join(dir, "media-root");
    mkdirSync(root);
    mkdirSync(path.join(dir, "audio-ws/out"), { recursive: true });
    const clip = wav(800, 5), sha = sha256Of(clip);
    writeFileSync(path.join(root, `${sha}.wav`), clip);
    const asset = { mediaId: "MED2-JAN-V-PS-0104-1-PROMPT", version: 1, kind: "audio", mime: "audio/wav", sha256: sha, bytes: clip.length, releaseEligibility: "isolated_evaluation_only", transcriptFr: "Touche la mangue.", durationMs: 800 };
    writeFileSync(path.join(root, "manifest.json"), JSON.stringify({ schema: "teka-v2-pilot-media/1", assets: [asset] }));
    writeFileSync(path.join(dir, "audio-ws/out/january-audio.json"), JSON.stringify([{ ...asset, provenance: { voice: "piper.fr_FR-siwis-medium.hifi92-ft.cf910fb", engine: "1.5.0", lengthScale: 1.15 } }]));
    const sources = path.join(dir, "sources.json");
    writeFileSync(sources, JSON.stringify({ schema: "teka-v2-sound-registry-sources/1", roots: {}, september: null, months: {}, provenance: [], decisions: [] }));
    const args = parseArgs(["--sources", sources, "--month", `january=${root}`, "--out", path.join(dir, "out")]);
    const { input, loaderWarnings } = collect(args);
    const out = buildRegistry(input);
    expect(out.registry.months).toEqual(["2027-01"]);
    expect(out.registry.assets).toHaveLength(1);
    expect(out.registry.assets[0]).toMatchObject({ sourceKind: "piper-tts", durationMs: 800, synthesis: { lengthScale: 1.15, noiseScale: null, settingsFromTool: false } });
    expect(measure(path.join(root, `${sha}.wav`), sha).bytes).toBe(clip.length);
    // The lessons (content/v2/january, when present) name media this one-clip test root lacks; without lessons the
    // loader reports that instead. Either way the gap is reported, not hidden.
    expect(loaderWarnings.join("\n")).toMatch(/january: (no lesson files|.* absent from input:manifest\.json)/);
    expect(() => parseArgs(["--month", "janvier=/x"])).toThrow(/known month/);
  });
});

/**
 * TD-72 test fixture: a SYNTHETIC frozen acceptance state + SHA256SUMS + release audio gate output, in the exact shapes of
 * tools/audio-qa acceptance_state (teka-v2-audio-acceptance/1) and scripts/v2/release-candidate/audio_acceptance_gate.py
 * (teka-v2-audio-gate/1, per-lesson `audio` list). For tests on synthetic test audio only: no file here is evidence of
 * any listening, acceptance or approval.
 */
import { createHash } from "node:crypto";
import { mkdtempSync, writeFileSync } from "node:fs";
import path from "node:path";
import { mediaRefKey } from "@/shared/contracts/v2/media";
import { pilotMediaUses, type PilotLesson } from "@/shared/contracts/v2/pilot";

export const ELIGIBLE = new Set(["HUMAN_ACCEPTED", "AUTO_ACCEPTED", "OWNER_POLICY_ACCEPTED"]);
export const TEST_POLICY = "teka-audio-acceptance/2.3.0 (FICTIF test)";
const sha = (b: string | Buffer) => createHash("sha256").update(b).digest("hex");

export type GateLesson = { lesson: string; lessonKey: string | null; audio: { ref: string; sha256: string }[] };

/** The audio (ref, sha256) of one lesson content, unique, in use order. */
export function lessonAudio(content: Pick<PilotLesson, "activities">): { ref: string; sha256: string }[] {
  const seen = new Map<string, { ref: string; sha256: string }>();
  for (const u of pilotMediaUses(content)) if (u.kind === "audio") seen.set(`${mediaRefKey(u.ref)}|${u.ref.sha256}`, { ref: mediaRefKey(u.ref), sha256: u.ref.sha256 });
  return [...seen.values()];
}

/**
 * Writes acceptance-state.json (every listed sha256 with `states[sha] ?? "AUTO_ACCEPTED"`, minus `omit`), SHA256SUMS
 * and gate.json computed by the same rule as audio_acceptance_gate.py. `tamper` edits the gate document before it is
 * written (to prove the operator re-checks it). Returns the paths and the gate sha256.
 */
export function writeAudioGate(
  dir: string,
  lessons: GateLesson[],
  o: { states?: Record<string, string>; omit?: string[]; extraFiles?: { sha256: string; state: string }[]; policy?: string; ownerPolicy?: { id: string; sha256: string } | null; lessonSourceSha256?: string; tamper?: (gate: Record<string, unknown>) => void } = {},
): { gate: string; state: string; sums: string; gateSha256: string; stateSha256: string } {
  const at = mkdtempSync(path.join(dir, "audio-gate-"));
  const omit = new Set(o.omit ?? []);
  const files = new Map<string, string>();
  for (const L of lessons) for (const a of L.audio) if (!omit.has(a.sha256)) files.set(a.sha256, o.states?.[a.sha256] ?? "AUTO_ACCEPTED");
  for (const f of o.extraFiles ?? []) files.set(f.sha256, f.state);
  const policy = o.policy ?? TEST_POLICY;
  const stateBytes = Buffer.from(
    JSON.stringify({ schema: "teka-v2-audio-acceptance/1", policy, notice: "FICTIF test state", inputs: { corrections: { buildInputs: { ownerPolicy: o.ownerPolicy === undefined ? { id: "OWNER-GENERAL-AUDIO-APPROVAL-2026-12-11", sha256: "ee9395f9d89851c81836d374c5657e8592f976fe17679608211cdb14fa7c181b" } : o.ownerPolicy } } }, files: [...files.entries()].map(([s, state]) => ({ sha256: s, state, reasons: [state.toLowerCase()] })) }),
  );
  const statePath = path.join(at, "acceptance-state.json");
  writeFileSync(statePath, stateBytes);
  writeFileSync(path.join(at, "SHA256SUMS"), `${sha(stateBytes)}  acceptance-state.json\n`);
  const results = lessons.map((L) => {
    const audio = L.audio.map((a) => ({ ref: a.ref, sha256: a.sha256, state: files.get(a.sha256) ?? "UNKNOWN" }));
    const blocking = audio.filter((a) => !ELIGIBLE.has(a.state)).map((a) => ({ ...a, reasons: ["FICTIF"] }));
    if (audio.length === 0) blocking.push({ ref: null as unknown as string, sha256: null as unknown as string, state: "NO_AUDIO", reasons: ["FICTIF"] });
    return { lesson: L.lesson, lessonKey: L.lessonKey, audioFiles: audio.length, audioEligible: blocking.length === 0, blocking, audio };
  });
  const gate: Record<string, unknown> = {
    schema: "teka-v2-audio-gate/1",
    policy,
    acceptanceStateSha256: sha(stateBytes),
    lessonSourceSha256: o.lessonSourceSha256 ?? sha("FICTIF lesson source"),
    correctionsLedger: null,
    lessons: results.length,
    audioEligible: results.filter((r) => r.audioEligible).length,
    excluded: results.filter((r) => !r.audioEligible).map((r) => r.lesson),
    results,
    notice: "FICTIF test gate",
  };
  o.tamper?.(gate);
  const gateBytes = Buffer.from(JSON.stringify(gate, null, 1) + "\n");
  const gatePath = path.join(at, "gate.json");
  writeFileSync(gatePath, gateBytes);
  return { gate: gatePath, state: statePath, sums: path.join(at, "SHA256SUMS"), gateSha256: sha(gateBytes), stateSha256: sha(stateBytes) };
}

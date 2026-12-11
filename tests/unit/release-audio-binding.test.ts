/**
 * TD-72 (Phase 09-A.2): the release audio gate is a required, hashed input of publication. Offline unit tests of
 * release-lib verifyAudioBinding / assertAudioBinding / the envelope binding (rehearsal and production) and the
 * publishPackage / publishProduction fail-closed entry. Synthetic packages (fake bytes), synthetic test keys and a
 * synthetic acceptance state only (tests/support/audio-gate-fixture.ts); no database, no network.
 */
import { createHash, generateKeyPairSync, sign } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import type pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PILOT_AUDIO_TEXT_FIELD, PILOT_MEDIA_RELEASE_ELIGIBILITY, PILOT_MEDIA_RELEASE_SCHEMA } from "@/server/v2/pilot/media";
import { mediaRefKey } from "@/shared/contracts/v2/media";
import { pilotLesson, pilotMediaUses, type PilotLesson } from "@/shared/contracts/v2/pilot";
import { PILOT_FIXTURE_CALENDAR_PROFILE_ID } from "@/shared/contracts/v2/pilot-transport";
import {
  APPROVAL_SCHEMA,
  assertAudioBinding,
  digestOf,
  loadPackage,
  PACKAGE_SCHEMA,
  PRODUCTION_APPROVAL_SCHEMA,
  publishPackage,
  publishProduction,
  ReleaseRefused,
  verifyApproval,
  verifyAudioBinding,
  verifyProductionApproval,
  type LoadedPackage,
} from "../../scripts/v2/release-lib";
import { lessonAudio, writeAudioGate, type GateLesson } from "../support/audio-gate-fixture";

const sha = (b: string | Buffer) => createHash("sha256").update(b).digest("hex");
let work: string;
beforeAll(() => {
  work = mkdtempSync(path.join(tmpdir(), "teka-td72-unit-"));
});
afterAll(() => rmSync(work, { recursive: true, force: true }));

const FIXED = "MED2-PILOT-VOICE-PS-ECOUTE-POMME-PROMPT";
function lessonWith(versions: Record<string, number> = {}, title?: string): PilotLesson {
  const raw = JSON.parse(readFileSync(path.join(process.cwd(), "content/v2/pilot/ps-les-mots-du-jardin.json"), "utf8")) as { lesson: Record<string, unknown> };
  const pin = (v: unknown): unknown => {
    if (Array.isArray(v)) return v.map(pin);
    if (!v || typeof v !== "object") return v;
    const o: Record<string, unknown> = Object.fromEntries(Object.entries(v).map(([k, x]) => [k, pin(x)]));
    if (typeof o.mediaId === "string" && typeof o.version === "number" && !("sha256" in o)) {
      o.version = versions[o.mediaId] ?? o.version;
      o.sha256 = sha(`${o.mediaId}@${o.version as number}`);
    }
    return o;
  };
  const lesson = pin(raw.lesson) as Record<string, unknown>;
  if (title) lesson.titleFr = title;
  return pilotLesson.parse(lesson);
}
type Ed = { lessonKey: string; versionNo: number; date: string; supersedes: { lessonKey: string; versionNo: number } | null; content: PilotLesson };

async function pkgOf(label: string, editions: Ed[]): Promise<LoadedPackage> {
  const dir = mkdtempSync(path.join(work, `${label}-`));
  const assets = new Map<string, Record<string, unknown>>();
  for (const e of editions) {
    const acts = new Map(e.content.activities.map((a) => [a.key, a] as const));
    for (const u of pilotMediaUses(e.content)) {
      const key = mediaRefKey(u.ref);
      if (assets.has(key)) continue;
      const bytes = Buffer.from(`${u.ref.mediaId}@${u.ref.version}`);
      const common = { mediaId: u.ref.mediaId, version: u.ref.version, sha256: u.ref.sha256, bytes: bytes.length, releaseEligibility: PILOT_MEDIA_RELEASE_ELIGIBILITY };
      if (u.kind === "illustration") assets.set(key, { ...common, kind: "illustration", mime: "image/png", altFr: "FICTIF", widthPx: 256, heightPx: 256 });
      else {
        const field = Object.hasOwn(PILOT_AUDIO_TEXT_FIELD, u.role) ? PILOT_AUDIO_TEXT_FIELD[u.role as keyof typeof PILOT_AUDIO_TEXT_FIELD] : null;
        const text = field ? acts.get(u.activityKey)?.[field] : undefined;
        assets.set(key, { ...common, kind: "audio", mime: "audio/mpeg", transcriptFr: typeof text === "string" ? text : "FICTIF", durationMs: 1200 });
      }
      writeFileSync(path.join(dir, `${u.ref.sha256}.${u.kind === "illustration" ? "png" : "mp3"}`), bytes);
    }
  }
  writeFileSync(path.join(dir, "manifest.json"), JSON.stringify({ schema: PILOT_MEDIA_RELEASE_SCHEMA, assets: [...assets.entries()].sort(([x], [y]) => (x < y ? -1 : 1)).map(([, v]) => v) }));
  writeFileSync(
    path.join(dir, "package.json"),
    JSON.stringify({
      schema: PACKAGE_SCHEMA,
      contentOrigin: "canonical",
      sourceReleaseId: "fx-v2-td72-release",
      calendar: { profileId: PILOT_FIXTURE_CALENDAR_PROFILE_ID, versionNo: 1 },
      editions: editions.map((e) => ({
        lessonKey: e.lessonKey,
        versionNo: e.versionNo,
        grade: "PS",
        date: e.date,
        slot: 1,
        supersedes: e.supersedes,
        resumePolicy: e.supersedes ? "closed" : null,
        contentPin: digestOf(e.content),
        content: e.content,
      })),
    }),
  );
  return loadPackage(dir);
}

const refusal = (fn: () => unknown): ReleaseRefused => {
  try {
    fn();
  } catch (e) {
    if (e instanceof ReleaseRefused) return e;
    throw e;
  }
  throw new Error("not refused");
};

const K1 = "pilot.ps.td72-a";
const K2 = "pilot.ps.td72-b";
const V1 = lessonWith();
const V2 = lessonWith({ [FIXED]: 2 });
const gl = (lesson: string, lessonKey: string, content: PilotLesson): GateLesson => ({ lesson, lessonKey, audio: lessonAudio(content) });
const D_OLD = sha(`${FIXED}@1`);

describe("verifyAudioBinding: happy path and every refusal", () => {
  it("binds a package whose every edition is an eligible gate lesson with exactly the gate's audio", async () => {
    const pkg = await pkgOf("ok", [
      { lessonKey: K1, versionNo: 1, date: "2026-09-01", supersedes: null, content: V1 },
      { lessonKey: K2, versionNo: 1, date: "2026-09-02", supersedes: null, content: V1 },
    ]);
    const g = writeAudioGate(work, [gl("2026-09-01-PS", K1, V1), gl("2026-09-02-PS", K2, V1)], { states: { [D_OLD]: "OWNER_POLICY_ACCEPTED" } });
    const b = verifyAudioBinding(pkg, g);
    expect(b.gateSha256).toBe(g.gateSha256);
    expect(b.acceptanceStateSha256).toBe(g.stateSha256);
    expect(b.packageSha256).toBe(pkg.packageSha256);
    expect(b.editions.map((e) => e.edition)).toEqual([`${K1}@1`, `${K2}@1`]);
    expect(assertAudioBinding(pkg, { audioGateSha256: g.gateSha256 }, b)).toBe(b);
    // HUMAN_ACCEPTED is eligible too.
    const h = writeAudioGate(work, [gl("L", K1, V1), gl("M", K2, V1)], { states: { [D_OLD]: "HUMAN_ACCEPTED" } });
    expect(verifyAudioBinding(pkg, h).gateSha256).toBe(h.gateSha256);
  });

  it.each(["REGENERATION_REQUIRED", "BLOCKED", "HUMAN_REVIEW_REQUIRED", "REFUSED"])("refuses a lesson with a file in state %s (confirmed defect / refused recording)", async (state) => {
    const pkg = await pkgOf(`bad-${state}`, [{ lessonKey: K1, versionNo: 1, date: "2026-09-01", supersedes: null, content: V1 }]);
    const g = writeAudioGate(work, [gl("2026-09-01-PS", K1, V1)], { states: { [D_OLD]: state } });
    const e = refusal(() => verifyAudioBinding(pkg, g));
    expect(e.code).toBe("audio_not_eligible");
    expect(e.detail).toContain(`${FIXED}@1 ${state}`);
  });

  it("refuses unknown bytes: a file absent from the acceptance state (never evaluated / missing evidence)", async () => {
    const pkg = await pkgOf("unknown", [{ lessonKey: K1, versionNo: 1, date: "2026-09-01", supersedes: null, content: V1 }]);
    const g = writeAudioGate(work, [gl("2026-09-01-PS", K1, V1)], { omit: [D_OLD] });
    const e = refusal(() => verifyAudioBinding(pkg, g));
    expect(e.code).toBe("audio_not_eligible");
    expect(e.detail).toContain("UNKNOWN");
  });

  it("refuses changed bytes: the package audio differs from the gate's list for that lesson", async () => {
    const pkg = await pkgOf("changed", [{ lessonKey: K1, versionNo: 1, date: "2026-09-01", supersedes: null, content: V2 }]);
    const g = writeAudioGate(work, [gl("2026-09-01-PS", K1, V1)]); // the gate covers @1, the package ships @2
    const e = refusal(() => verifyAudioBinding(pkg, g));
    expect(e.code).toBe("audio_not_eligible");
    expect(e.detail).toMatch(/audio differs from the gate \(1 not covered by the gate: .*@2; 1 gate files not in the package: .*@1\)/);
  });

  it("refuses a lesson absent from the gate", async () => {
    const pkg = await pkgOf("absent", [{ lessonKey: K2, versionNo: 1, date: "2026-09-02", supersedes: null, content: V1 }]);
    const g = writeAudioGate(work, [gl("2026-09-01-PS", K1, V1)]);
    expect(refusal(() => verifyAudioBinding(pkg, g)).detail).toContain("lesson absent from the audio gate");
  });

  it("refuses a gate whose state file differs (sha mismatch), whose verdicts were edited, or that predates the per-lesson audio list", async () => {
    const pkg = await pkgOf("tamper", [{ lessonKey: K1, versionNo: 1, date: "2026-09-01", supersedes: null, content: V1 }]);
    const g = writeAudioGate(work, [gl("2026-09-01-PS", K1, V1)]);
    const other = writeAudioGate(work, [gl("2026-09-01-PS", K1, V1)], { extraFiles: [{ sha256: "e".repeat(64), state: "AUTO_ACCEPTED" }] });
    expect(refusal(() => verifyAudioBinding(pkg, { gate: g.gate, state: other.state })).code).toBe("audio_gate_mismatch");
    // A gate claiming AUTO_ACCEPTED for a file the state has BLOCKED.
    const edited = writeAudioGate(work, [gl("2026-09-01-PS", K1, V1)], {
      states: { [D_OLD]: "BLOCKED" },
      tamper: (gate) => {
        const r = (gate.results as { audio: { sha256: string; state: string }[]; audioEligible: boolean; blocking: unknown[] }[])[0]!;
        for (const a of r.audio) a.state = "AUTO_ACCEPTED";
        r.audioEligible = true;
        r.blocking = [];
      },
    });
    expect(refusal(() => verifyAudioBinding(pkg, edited)).code).toBe("audio_gate_mismatch");
    // audioEligible flipped on a lesson that has a blocking file.
    const flipped = writeAudioGate(work, [gl("2026-09-01-PS", K1, V1)], {
      states: { [D_OLD]: "BLOCKED" },
      tamper: (gate) => {
        (gate.results as { audioEligible: boolean; blocking: unknown[] }[])[0]!.audioEligible = true;
      },
    });
    expect(refusal(() => verifyAudioBinding(pkg, flipped)).code).toBe("audio_gate_invalid");
    // A gate output without the per-lesson audio list (gate before 7e896c16).
    const old = writeAudioGate(work, [gl("2026-09-01-PS", K1, V1)], {
      tamper: (gate) => {
        for (const r of gate.results as Record<string, unknown>[]) delete r.audio;
      },
    });
    expect(refusal(() => verifyAudioBinding(pkg, old)).code).toBe("audio_gate_invalid");
    // Unknown policy family, other schema, duplicate lesson key.
    expect(refusal(() => verifyAudioBinding(pkg, writeAudioGate(work, [gl("x", K1, V1)], { policy: "other/1.0" }))).code).toBe("audio_gate_invalid");
    // REVIEW-FINAL-09A2 MAJOR-1: release floor 2.3 on every state (no OWNER_POLICY_ACCEPTED file needed to be refused).
    for (const policy of ["teka-audio-acceptance/1.2.1 (t)", "teka-audio-acceptance/2.0.0 (t)", "teka-audio-acceptance/2.2.0 (t)", "teka-audio-acceptance/3.0.0 (t)"])
      expect(refusal(() => verifyAudioBinding(pkg, writeAudioGate(work, [gl("x", K1, V1)], { policy }))).code, policy).toBe("audio_gate_invalid");
    expect(verifyAudioBinding(pkg, writeAudioGate(work, [gl("x", K1, V1)], { policy: "teka-audio-acceptance/2.10.0 (t)" })).policy).toContain("2.10.0");
    // OWNER_POLICY_ACCEPTED only with the pinned owner decision record in the state.
    const opStates = Object.fromEntries(gl("x", K1, V1).audio.map((a) => [a.sha256, "OWNER_POLICY_ACCEPTED"]));
    expect(verifyAudioBinding(pkg, writeAudioGate(work, [gl("x", K1, V1)], { states: opStates })).policy).toContain("2.3.0");
    for (const ownerPolicy of [null, { id: "OWNER-GENERAL-AUDIO-APPROVAL-2026-12-11", sha256: "0".repeat(64) }, { id: "OTHER", sha256: "ee9395f9d89851c81836d374c5657e8592f976fe17679608211cdb14fa7c181b" }])
      expect(refusal(() => verifyAudioBinding(pkg, writeAudioGate(work, [gl("x", K1, V1)], { states: opStates, ownerPolicy }))).code).toBe("audio_gate_invalid");
    expect(refusal(() => verifyAudioBinding(pkg, writeAudioGate(work, [gl("x", K1, V1)], { tamper: (gate) => (gate.schema = "teka-v2-audio-gate/0") }))).code).toBe("audio_gate_invalid");
    expect(refusal(() => verifyAudioBinding(pkg, writeAudioGate(work, [gl("x", K1, V1), gl("y", K1, V1)]))).code).toBe("audio_gate_invalid");
  });

  it("correction and rollback editions: bound like any edition; earlier bytes must still be eligible in the CURRENT gate", async () => {
    // Content-only correction (same audio, other title) and a correction to new audio, both covered by the current gate.
    const corr = await pkgOf("corr", [{ lessonKey: K1, versionNo: 2, date: "2026-09-01", supersedes: { lessonKey: K1, versionNo: 1 }, content: lessonWith({ [FIXED]: 2 }, "FICTIF titre corrigé") }]);
    expect(verifyAudioBinding(corr, writeAudioGate(work, [gl("2026-09-01-PS", K1, V2)])).editions).toHaveLength(1);
    // Rollback to the v1 bytes after @1 was found defective in the current state: refused, with the reason named.
    const rollback = await pkgOf("rollback", [{ lessonKey: K1, versionNo: 3, date: "2026-09-01", supersedes: { lessonKey: K1, versionNo: 2 }, content: V1 }]);
    const now = writeAudioGate(work, [gl("2026-09-01-PS", K1, V1)], { states: { [D_OLD]: "REGENERATION_REQUIRED" } });
    const e = refusal(() => verifyAudioBinding(rollback, now));
    expect(e.code).toBe("audio_not_eligible");
    expect(e.detail).toContain("REGENERATION_REQUIRED");
    expect(e.detail).toContain("eligible in the CURRENT gate");
    // The same rollback with the bytes eligible now passes.
    expect(verifyAudioBinding(rollback, writeAudioGate(work, [gl("2026-09-01-PS", K1, V1)])).editions[0]!.edition).toBe(`${K1}@3`);
  });
});

describe("the binding is required by publication and named by the signed envelope", () => {
  const keys = generateKeyPairSync("ed25519");
  const pin = sha(keys.publicKey.export({ type: "spki", format: "der" }));
  const now = Date.parse("2026-12-11T12:00:00Z");
  const files = (body: Record<string, unknown>) => {
    const d = mkdtempSync(path.join(work, "env-"));
    const bytes = JSON.stringify(body);
    writeFileSync(path.join(d, "a.json"), bytes);
    writeFileSync(path.join(d, "a.sig"), sign(null, Buffer.from(bytes), keys.privateKey).toString("base64"));
    writeFileSync(path.join(d, "k.pem"), keys.publicKey.export({ type: "spki", format: "pem" }).toString());
    return { approval: path.join(d, "a.json"), signature: path.join(d, "a.sig"), key: path.join(d, "k.pem") };
  };
  const G = "a".repeat(64);
  const rehearsal = {
    schema: APPROVAL_SCHEMA,
    action: "publish",
    subjectSha256: "c".repeat(64),
    mediaManifestSha256: "d".repeat(64),
    purpose: "canonical_rehearsal",
    databaseName: "teka_test_td72",
    operator: "op",
    approvedBy: "FICTIF",
    approvalReference: "TD72",
    approvedAt: "2026-12-11T00:00:00Z",
    expiresAt: "2026-12-12T00:00:00Z",
    actorUserId: "11111111-1111-4111-8111-111111111111",
    attestsNoFictionalContent: true,
    acknowledgesProvisionalCurriculum: false,
  };
  const rx = { action: "publish" as const, subjectSha256: "c".repeat(64), mediaManifestSha256: "d".repeat(64), operator: "op", databaseName: "teka_test_td72" };

  it("rehearsal envelope: a publish envelope must name exactly the verified gate; an old envelope (no member) is refused", () => {
    expect(verifyApproval(files({ ...rehearsal, audioGateSha256: G }), { ...rx, audioGateSha256: G }, pin, now).audioGateSha256).toBe(G);
    const old = refusal(() => verifyApproval(files(rehearsal), { ...rx, audioGateSha256: G }, pin, now));
    expect([old.code, old.detail]).toEqual(["approval_mismatch", "audioGateSha256 missing: a publish envelope must name the audio gate (re-sign)"]);
    expect(refusal(() => verifyApproval(files({ ...rehearsal, audioGateSha256: null }), { ...rx, audioGateSha256: G }, pin, now)).code).toBe("approval_mismatch");
    expect(refusal(() => verifyApproval(files({ ...rehearsal, audioGateSha256: "b".repeat(64) }), { ...rx, audioGateSha256: G }, pin, now)).code).toBe("approval_mismatch");
    // The operator must supply the gate: an envelope naming one is refused without it.
    expect(refusal(() => verifyApproval(files({ ...rehearsal, audioGateSha256: G }), rx, pin, now)).code).toBe("approval_mismatch");
    // Not for other actions; malformed values never parse.
    const inv = { ...rehearsal, action: "invite", mediaManifestSha256: null };
    expect(verifyApproval(files(inv), { ...rx, action: "invite", mediaManifestSha256: null }, pin, now).action).toBe("invite");
    expect(refusal(() => verifyApproval(files({ ...inv, audioGateSha256: G }), { ...rx, action: "invite", mediaManifestSha256: null }, pin, now)).code).toBe("approval_mismatch");
    expect(refusal(() => verifyApproval(files({ ...rehearsal, audioGateSha256: "x" }), { ...rx, audioGateSha256: G }, pin, now)).code).toBe("approval_invalid");
  });

  it("production envelope: same binding", () => {
    const m = "d".repeat(64);
    const prod = { ...rehearsal, schema: PRODUCTION_APPROVAL_SCHEMA, purpose: "canonical_production", databaseName: "teka_production", clusterSystemIdentifier: "7000000000000000001", manifestDigests: [m], attestsBackupReceipt: true, expiresAt: "2026-12-11T23:00:00Z" };
    delete (prod as Record<string, unknown>).mediaManifestSha256;
    delete (prod as Record<string, unknown>).acknowledgesProvisionalCurriculum;
    const px = { action: "publish" as const, subjectSha256: "c".repeat(64), newManifestSha256: m, operator: "op", clusterSystemIdentifier: "7000000000000000001" };
    expect(verifyProductionApproval(files({ ...prod, audioGateSha256: G }), { ...px, audioGateSha256: G }, pin, now).audioGateSha256).toBe(G);
    expect(refusal(() => verifyProductionApproval(files(prod), { ...px, audioGateSha256: G }, pin, now)).code).toBe("approval_mismatch");
    expect(refusal(() => verifyProductionApproval(files({ ...prod, audioGateSha256: "b".repeat(64) }), { ...px, audioGateSha256: G }, pin, now)).code).toBe("approval_mismatch");
    const act = { ...prod, action: "activate", audioGateSha256: G };
    expect(refusal(() => verifyProductionApproval(files(act), { ...px, action: "activate", newManifestSha256: null }, pin, now)).code).toBe("approval_mismatch");
  });

  it("publishPackage / publishProduction refuse before any database read without a verified binding for this package, or when the envelope names another gate", async () => {
    const never = { query: () => Promise.reject(new Error("must not query")) } as unknown as pg.Client;
    const pkg = await pkgOf("pub", [{ lessonKey: K1, versionNo: 1, date: "2026-09-01", supersedes: null, content: V1 }]);
    const twin = await pkgOf("pub2", [{ lessonKey: K1, versionNo: 1, date: "2026-09-01", supersedes: null, content: V1 }]);
    const g = writeAudioGate(work, [gl("2026-09-01-PS", K1, V1)]);
    const b = verifyAudioBinding(pkg, g);
    const a = { approvalReference: "r", operator: "op", approvalSha256: "0".repeat(64), keySha256: "0".repeat(64), approvedBy: "FICTIF", actorUserId: null, audioGateSha256: g.gateSha256 };
    const code = async (p: Promise<unknown>) => p.then(() => "resolved", (e: unknown) => (e instanceof ReleaseRefused ? `${e.code}` : `other: ${String(e)}`));
    expect(await code(publishPackage(never, pkg, a, undefined, undefined as never))).toBe("audio_gate_invalid");
    // A binding object is not transferable: same bytes, other loaded object, refused.
    expect(await code(publishPackage(never, twin, a, undefined, b))).toBe("audio_gate_invalid");
    // A forged binding (same fields, not produced by verifyAudioBinding) is refused.
    expect(await code(publishPackage(never, pkg, a, undefined, { ...b }))).toBe("audio_gate_invalid");
    expect(await code(publishPackage(never, pkg, { ...a, audioGateSha256: "b".repeat(64) }, undefined, b))).toBe("approval_mismatch");
    expect(await code(publishPackage(never, pkg, { ...a, audioGateSha256: null }, undefined, b))).toBe("approval_mismatch");
    const pa = { ...a, schema: PRODUCTION_APPROVAL_SCHEMA, manifestDigests: [pkg.mediaManifestSha256], audioGateSha256: "b".repeat(64) } as unknown as Parameters<typeof publishProduction>[2];
    expect(await code(publishProduction(never, pkg, pa, "/nonexistent", b))).toBe("approval_mismatch");
    // With a valid binding and the matching envelope, the first thing publishPackage does is read the database.
    expect(await code(publishPackage(never, pkg, a, undefined, b))).toBe("other: Error: must not query");
  });
});

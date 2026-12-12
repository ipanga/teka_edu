/**
 * Phase 09-A.2 (RELEASE TASK 2): the production package builder in PILOT-SUBSET mode (scripts/v2/package-builder/
 * pilot-release.ts, cli.ts build-pilot), offline, on a SYNTHETIC frozen candidate (tests/support/pilot-subset-fixture.ts:
 * real September documents, fictional media ids and bytes). Proves: only audio-eligible lessons are packaged, --only
 * narrows and refuses non-eligible / unknown slots, every document is the approved one (sha256 bound to the frozen
 * manifest, read from the export root), the gate / state / manifest / freeze sums are bound and recorded, the written
 * package passes the operator's own verifyAudioBinding, and corrections / rollbacks are additive versions.
 */
import { appendFileSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { BuildRefused, ledgerText, parseLedger, priorManifestFrom, releaseManifestFrom, sha256 } from "../../scripts/v2/package-builder/lib";
import { buildPilotRelease, mergeSources, parseSourceOverrides, parseSums, type PilotBuildOptions } from "../../scripts/v2/package-builder/pilot-release";
import { appendedPins, digestOf, loadPackage, verifyAudioBinding } from "../../scripts/v2/release-lib";
import { writePilotFixture, type PilotFixture } from "../support/pilot-subset-fixture";

let work: string;
let fx: PilotFixture;
let n = 0;
const out = () => path.join(work, `pkg-${++n}`);
const BUILDER = { commit: "1".repeat(40), dirty: false };

const opts = (f: PilotFixture, over: Partial<PilotBuildOptions> = {}): PilotBuildOptions => ({
  exportRoot: f.exportRoot,
  contentCommit: "0".repeat(40),
  pilotManifest: f.pilotManifest,
  sourceFiles: [f.sources],
  audio: { gate: f.gate, state: f.state },
  freezeSums: f.freezeSums,
  mediaRoot: f.mediaRoot,
  ledger: [],
  ledgerSha256: null,
  prior: [],
  firstRelease: true,
  builder: BUILDER,
  out: out(),
  ...over,
});

async function refusal(p: Promise<unknown>): Promise<BuildRefused & { code: string }> {
  try {
    await p;
  } catch (e) {
    if (e instanceof BuildRefused || (e as { name?: string }).name === "ReleaseRefused") return e as BuildRefused;
    throw e;
  }
  throw new Error("expected a refusal");
}
const releaseManifest = (dir: string) => JSON.parse(readFileSync(path.join(dir, "release-manifest.json"), "utf8")) as { inputs: { pilotRelease: Record<string, unknown>; monthValidator: unknown }; package: Record<string, unknown> };

beforeAll(() => {
  work = mkdtempSync(path.join(tmpdir(), "teka-p09a2-subset-"));
  fx = writePilotFixture(work, { states: { "2026-09-03-PS": "REGENERATION_REQUIRED" } });
});
afterAll(() => rmSync(work, { recursive: true, force: true }));

describe("selection and binding", () => {
  it("packages only the audio-eligible lessons, binds gate / state / manifest / sums, passes the operator's binding", async () => {
    const o = opts(fx);
    const r = await buildPilotRelease(o);
    expect([r.editions, r.selected, r.excludedByGate]).toEqual([2, 2, ["2026-09-03-PS"]]);
    const pkg = await loadPackage(o.out);
    expect(pkg.editions.map((e) => `${e.lessonKey}@${e.versionNo}`).sort()).toEqual(["pilot.september.LSN2-PS-9002@1", "pilot.september.LSN2-PS-9003@1"]);
    expect(verifyAudioBinding(pkg, o.audio).gateSha256).toBe(fx.gateSha256);
    const pr = releaseManifest(o.out).inputs.pilotRelease;
    expect(pr).toMatchObject({
      mode: "pilot-subset",
      pilotManifestSha256: sha256(readFileSync(fx.pilotManifest)),
      audioGateSha256: fx.gateSha256,
      acceptanceStateSha256: sha256(readFileSync(fx.state)),
      freezeSumsSha256: sha256(readFileSync(fx.freezeSums)),
      selection: { selected: ["2026-09-01-PS", "2026-09-02-PS"], excludedByGate: ["2026-09-03-PS"], only: null },
    });
    expect((pr.freezeSumsChecked as string[]).length).toBe(4);
    // REVIEW-FINAL-09A2 MINOR 5: the month validator did not run on a subset and the manifest says so.
    expect(releaseManifest(o.out).inputs.monthValidator).toEqual({ ran: false, reason: expect.stringContaining("pilot-subset") as unknown, rows: 2 });
    expect((pr.documents as { sha256: string }[]).map((d) => d.sha256)).toEqual([fx.slots.get("2026-09-01-PS")!.sha256, fx.slots.get("2026-09-02-PS")!.sha256]);
    expect(releaseManifest(o.out).package.mediaManifestSha256).toBe(pkg.mediaManifestSha256);
    // The frozen-only narrations (not in the base root) are in the package, byte for byte.
    const assets = (JSON.parse(readFileSync(path.join(o.out, "manifest.json"), "utf8")) as { assets: { mediaId: string; version: number; sha256: string }[] }).assets;
    for (const a of fx.slots.get("2026-09-02-PS")!.audio) {
      expect(assets.find((x) => `${x.mediaId}@${x.version}` === a.ref)?.sha256).toBe(a.sha256);
      expect(sha256(readFileSync(path.join(o.out, `${a.sha256}.mp3`)))).toBe(a.sha256);
    }
    // The excluded lesson leaves nothing behind (no edition, no media of its own).
    expect(JSON.stringify(JSON.parse(readFileSync(path.join(o.out, "package.json"), "utf8")))).not.toContain("les-mots-du-jardin");
  });

  it("is deterministic: same inputs, byte-identical package", async () => {
    const a = opts(fx);
    const b = opts(fx);
    const ra = await buildPilotRelease(a);
    const rb = await buildPilotRelease(b);
    expect([ra.packageSha256, ra.mediaManifestSha256, ra.releaseManifestSha256]).toEqual([rb.packageSha256, rb.mediaManifestSha256, rb.releaseManifestSha256]);
  });

  it("--only narrows; a non-eligible or unknown slot is refused, never dropped", async () => {
    const o = opts(fx, { only: ["2026-09-02-PS"] });
    expect((await buildPilotRelease(o)).editions).toBe(1);
    expect(releaseManifest(o.out).inputs.pilotRelease).toMatchObject({ selection: { only: ["2026-09-02-PS"], selected: ["2026-09-02-PS"] } });
    expect((await refusal(buildPilotRelease(opts(fx, { only: ["2026-09-01-PS", "2026-09-03-PS"] })))).code).toBe("only_not_eligible");
    expect((await refusal(buildPilotRelease(opts(fx, { only: ["2026-09-30-PS"] })))).code).toBe("only_unknown");
  });

  it("nothing eligible: refused", async () => {
    const f = writePilotFixture(work, { states: { "2026-09-01-PS": "BLOCKED", "2026-09-02-PS": "HUMAN_REVIEW_REQUIRED", "2026-09-03-PS": "REGENERATION_REQUIRED" } });
    expect((await refusal(buildPilotRelease(opts(f)))).code).toBe("nothing_eligible");
  });
});

describe("approved documents", () => {
  it("refuses a document whose bytes differ from the frozen manifest, a missing source, a conflicting source", async () => {
    const f = writePilotFixture(work, { states: { "2026-09-03-PS": "REGENERATION_REQUIRED" } });
    appendFileSync(path.join(f.exportRoot, f.slots.get("2026-09-01-PS")!.source), " ");
    expect((await refusal(buildPilotRelease(opts(f, { freezeSums: undefined })))).code).toBe("document_mismatch");
    const only02 = path.join(work, "only-02.txt");
    writeFileSync(only02, `--source 2026-09-02-PS=${fx.slots.get("2026-09-02-PS")!.source}\n`);
    expect((await refusal(buildPilotRelease(opts(fx, { sourceFiles: [only02], freezeSums: undefined })))).code).toBe("source_missing");
    const other = path.join(work, "conflict.txt");
    writeFileSync(other, "--source 2026-09-01-PS=docs/fx-pilot/elsewhere.json\n");
    expect((await refusal(buildPilotRelease(opts(fx, { sourceFiles: [fx.sources, other], freezeSums: undefined })))).code).toBe("source_conflict");
  });

  it("parses the freeze's source-overrides format strictly", () => {
    expect(parseSourceOverrides("# c\n--source 2026-09-01-PS=docs/a/PS.json\n\n").get("2026-09-01-PS")).toBe("docs/a/PS.json");
    for (const bad of ["--source 2026-09-01-PS=/abs/PS.json", "--source 2026-09-01-PS=docs/../x.json", "--source 2026-09-01-XS=docs/a.json", "source 2026-09-01-PS=docs/a.json"]) {
      expect(() => parseSourceOverrides(bad)).toThrow(BuildRefused);
    }
    expect(() => mergeSources([new Map([["2026-09-01-PS", "a.json"]]), new Map([["2026-09-01-PS", "b.json"]])])).toThrow(/source_conflict/);
    expect(parseSums("ab".repeat(32) + "  ./x/y.json\n").get("x/y.json")).toBe("ab".repeat(32));
  });
});

describe("freeze and gate binding", () => {
  it("refuses a gate computed from another pilot manifest, a state that is not the gate's, tampered freeze sums", async () => {
    const other = writePilotFixture(work, { revise: ["2026-09-01-PS"] });
    expect((await refusal(buildPilotRelease(opts(fx, { audio: { gate: other.gate, state: other.state }, freezeSums: undefined })))).code).toBe("audio_gate_mismatch");
    expect((await refusal(buildPilotRelease(opts(fx, { audio: { gate: fx.gate, state: other.state }, freezeSums: undefined })))).code).toBe("audio_gate_mismatch");
    const sums = path.join(path.dirname(fx.freezeSums), "TAMPERED.SHA256SUMS");
    writeFileSync(sums, readFileSync(fx.freezeSums, "utf8").replace(/^./, (c) => (c === "0" ? "1" : "0")));
    expect((await refusal(buildPilotRelease(opts(fx, { freezeSums: sums })))).code).toBe("freeze_mismatch");
    const partial = path.join(path.dirname(fx.freezeSums), "PARTIAL.SHA256SUMS");
    writeFileSync(partial, readFileSync(fx.freezeSums, "utf8").split("\n").slice(1).join("\n"));
    expect((await refusal(buildPilotRelease(opts(fx, { freezeSums: partial })))).code).toBe("freeze_mismatch");
  });

  it("2.6 (TD-86): --min-audio-policy refuses a gate of a lower policy, accepts an equal or higher one", async () => {
    const pol = String((JSON.parse(readFileSync(fx.gate, "utf8")) as { policy?: unknown }).policy);
    const m = /^teka-audio-acceptance\/(\d+)\.(\d+)\./.exec(pol)!;
    const [maj, min] = [Number(m[1]), Number(m[2])];
    expect((await refusal(buildPilotRelease(opts(fx, { minAudioPolicy: `${maj}.${min + 1}` })))).code).toBe("audio_policy_below_floor");
    expect((await refusal(buildPilotRelease(opts(fx, { minAudioPolicy: `${maj + 1}.0` })))).code).toBe("audio_policy_below_floor");
    expect((await refusal(buildPilotRelease(opts(fx, { minAudioPolicy: "2.6.0" })))).code).toBe("usage");
    expect((await buildPilotRelease(opts(fx, { minAudioPolicy: `${maj}.${min}` }))).editions).toBe(2);
  });

  it("refuses a gate ref the base media root binds to other bytes", async () => {
    const ref = writePilotFixture(work).slots.get("2026-09-01-PS")!.audio[0]!.ref;
    const f = writePilotFixture(work, { baseOverride: { [ref]: "FICTIF other bytes" } });
    expect((await refusal(buildPilotRelease(opts(f)))).code).toBe("audio_ref_conflict");
  });
});

describe("corrections and rollbacks: additive versions through the same builder", () => {
  it("first release, then a content-only correction (@2), then a rollback (@3 = @1 content); unchanged lessons left out", async () => {
    const first = opts(fx);
    await buildPilotRelease(first);
    const p1 = await loadPackage(first.out);
    const history = (dirs: string[]) => ({
      prior: dirs.map((d) => priorManifestFrom(readFileSync(path.join(d, "manifest.json")))),
      releases: dirs.map((d) => releaseManifestFrom(readFileSync(path.join(d, "release-manifest.json")))),
    });
    let ledger = parseLedger(ledgerText(appendedPins([], p1.editions)));
    // Re-building the same freeze against its own history: nothing changed.
    expect((await refusal(buildPilotRelease(opts(fx, { firstRelease: false, ledger, ledgerSha256: sha256(ledgerText(ledger)), ...history([first.out]) })))).code).toBe("nothing_to_publish");
    // A first-release build over a published ledger is refused.
    expect((await refusal(buildPilotRelease(opts(fx, { ledger })))).code).toBe("first_release_conflict");

    const revised = writePilotFixture(work, { states: { "2026-09-03-PS": "REGENERATION_REQUIRED" }, revise: ["2026-09-01-PS"] });
    const corr = opts(revised, { firstRelease: false, ledger, ledgerSha256: sha256(ledgerText(ledger)), ...history([first.out]) });
    const rc = await buildPilotRelease(corr);
    expect([rc.editions, rc.corrections, rc.unchanged]).toEqual([1, 1, 1]);
    const p2 = await loadPackage(corr.out);
    expect(p2.editions.map((e) => [e.lessonKey, e.versionNo, e.supersedes, e.resumePolicy])).toEqual([["pilot.september.LSN2-PS-9002", 2, { lessonKey: "pilot.september.LSN2-PS-9002", versionNo: 1 }, "closed"]]);
    verifyAudioBinding(p2, corr.audio);

    ledger = parseLedger(ledgerText([...ledger, ...appendedPins(ledger, p2.editions)]));
    const back = opts(fx, { firstRelease: false, ledger, ledgerSha256: sha256(ledgerText(ledger)), ...history([first.out, corr.out]), only: ["2026-09-01-PS"] });
    await buildPilotRelease(back);
    const p3 = await loadPackage(back.out);
    const v1 = p1.editions.find((e) => e.lessonKey === "pilot.september.LSN2-PS-9002")!;
    expect(p3.editions.map((e) => [e.versionNo, e.supersedes?.versionNo, digestOf(e.content) === digestOf(v1.content)])).toEqual([[3, 2, true]]);
  });

  it("a non-first build needs the ledger and the store history", async () => {
    expect((await refusal(buildPilotRelease(opts(fx, { firstRelease: false })))).code).toBe("prior_required");
  });
});

describe("owner signing template (09-A.2)", () => {
  it("the production publish envelope template has exactly the schema's members, audioGateSha256 included", async () => {
    const { productionApproval } = await import("../../scripts/v2/release-lib");
    const t = JSON.parse(readFileSync(path.resolve(import.meta.dirname, "../../docs/v2-phase09a2/release/publish-envelope-production.TEMPLATE.json"), "utf8")) as Record<string, unknown>;
    expect(Object.keys(t).sort()).toEqual(Object.keys(productionApproval.shape).sort());
    expect(t.audioGateSha256).toMatch(/REQUIRED/);
    const filled = { ...t, subjectSha256: "a".repeat(64), manifestDigests: ["b".repeat(64)], clusterSystemIdentifier: "7000000000000000001", operator: "FICTIF", approvedBy: "FICTIF", approvalReference: "FICTIF-1", approvedAt: "2026-12-11T10:00:00Z", expiresAt: "2026-12-11T20:00:00Z", actorUserId: "00000000-0000-4000-8000-000000000001", audioGateSha256: "c".repeat(64) };
    expect(t.actorUserId).toMatch(/REQUIRED for publish/);
    expect(productionApproval.safeParse(filled).success).toBe(true);
  });
});

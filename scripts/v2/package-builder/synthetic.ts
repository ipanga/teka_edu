/**
 * TEKA-V2-P07B1 synthetic « future » package (TEST FIXTURE ONLY; docs/v2-phase07b1/ops/README.md).
 *
 * Proves forward compatibility of the canonical release path with a month after January 2027 WITHOUT any real February
 * content: every French text is a fictional placeholder ("FICTIF …"), every media id is MED2-SYNTH-…, every media byte
 * is a fictional placeholder string. Only the lesson STRUCTURE (activity kinds, objective) is taken from the PS baseline
 * pilot so that the server's own validators accept it. This is never real content, never reviewed, never for any server.
 *
 *   tsx scripts/v2/package-builder/cli.ts synthetic-future --media-root-out <abs new dir> --out <abs new package dir>
 *       [--ledger <abs pins.json>] (--prior-store <abs store>… | --first-release) [--days N]
 *
 * The package itself goes through the builder's own assemblePackage + writePackage (same checks, same self-verification).
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { createHash } from "node:crypto";
import { PILOT_AUDIO_TEXT_FIELD, PILOT_MEDIA_ELIGIBILITY, PILOT_MEDIA_SCHEMA } from "../../../src/server/v2/pilot/media";
import { mediaRefKey } from "../../../src/shared/contracts/v2/media";
import { pilotLesson, pilotMediaUses, type PilotLesson } from "../../../src/shared/contracts/v2/pilot";
import { REPO_ROOT } from "../month";

export const SYNTHETIC_MONTH = "2027-02";
export const SYNTHETIC_KEY_PREFIX = "synthetic.future";
const sha = (b: string | Buffer) => createHash("sha256").update(b).digest("hex");

/** A fictional lesson n: baseline PS structure, placeholder texts, MED2-SYNTH-<n>-… media pinned to fictional bytes. */
export function placeholderLesson(n: number, bump = ""): PilotLesson {
  const raw = JSON.parse(readFileSync(path.join(REPO_ROOT, "content/v2/pilot/ps-les-mots-du-jardin.json"), "utf8")) as { lesson: unknown };
  const ids = new Map<string, string>();
  let texts = 0;
  const walk = (v: unknown, key = ""): unknown => {
    if (Array.isArray(v)) return v.map((x) => walk(x));
    if (typeof v === "string" && key.endsWith("Fr")) {
      texts += 1;
      return key === "titleFr" ? `FICTIF leçon future ${n}` : key === "labelFr" ? `FICTIF ${n}.${texts}` : `FICTIF texte provisoire ${n}.${texts}.`;
    }
    if (!v || typeof v !== "object") return v;
    const o: Record<string, unknown> = Object.fromEntries(Object.entries(v).map(([k, x]) => [k, walk(x, k)]));
    if (typeof o.mediaId === "string" && typeof o.version === "number") {
      if (!ids.has(o.mediaId)) ids.set(o.mediaId, `MED2-SYNTH-F${n}-${ids.size + 1}`);
      o.mediaId = ids.get(o.mediaId);
      o.version = 1;
      o.sha256 = sha(`FICTIF ${o.mediaId as string}@1${bump}`);
    }
    return o;
  };
  return pilotLesson.parse(walk(raw.lesson));
}

/** A media root (evaluation schema, as every month root) holding the lessons' fictional media bytes. */
export function writeFictionalRoot(dir: string, lessons: readonly PilotLesson[], bump = ""): void {
  mkdirSync(dir, { recursive: true });
  const assets = new Map<string, Record<string, unknown>>();
  for (const l of lessons) {
    const acts = new Map(l.activities.map((a) => [a.key, a] as const));
    for (const u of pilotMediaUses(l)) {
      const key = mediaRefKey(u.ref);
      if (assets.has(key)) continue;
      const bytes = Buffer.from(`FICTIF ${u.ref.mediaId}@${u.ref.version}${bump}`);
      const common = { mediaId: u.ref.mediaId, version: u.ref.version, sha256: u.ref.sha256, bytes: bytes.length, releaseEligibility: PILOT_MEDIA_ELIGIBILITY };
      if (u.kind === "illustration") assets.set(key, { ...common, kind: "illustration", mime: "image/png", altFr: "FICTIF illustration de test", widthPx: 256, heightPx: 256 });
      else {
        const field = Object.hasOwn(PILOT_AUDIO_TEXT_FIELD, u.role) ? PILOT_AUDIO_TEXT_FIELD[u.role as keyof typeof PILOT_AUDIO_TEXT_FIELD] : null;
        const text = field ? acts.get(u.activityKey)?.[field] : undefined;
        assets.set(key, { ...common, kind: "audio", mime: "audio/mpeg", transcriptFr: typeof text === "string" ? text : "FICTIF transcription", durationMs: 1200 });
      }
      writeFileSync(path.join(dir, `${u.ref.sha256}.${u.kind === "illustration" ? "png" : "mp3"}`), bytes, { flag: "wx" });
    }
  }
  writeFileSync(path.join(dir, "manifest.json"), JSON.stringify({ schema: PILOT_MEDIA_SCHEMA, assets: [...assets.values()] }), { flag: "wx" });
}

/**
 * TEKA-V2-P07C Superadmin media inventory: the media manifests THIS server serves (the local fixture store,
 * TEKA_V2_PILOT_MEDIA_ROOT + TEKA_V2_PILOT_MEDIA_MANIFESTS, or the single fixture root), read with the pilot media
 * module's own checks (src/server/v2/pilot/media.ts; no new filesystem access, no path ever leaves the server), joined
 * with the console's review records (migration 0030).
 *
 * Production eligibility is COMPUTED and is always « no » here: every fixture entry is "isolated_evaluation_only", and
 * rights clearance is the owner's human gate G4, which this console can never record (the SQL vocabulary has no
 * « cleared » value). Synthetic placeholders are flagged and are never eligible, reviewed or not.
 */
import { loadPilotFixtureStore, loadPilotMediaIndex, readPilotMediaFile, type PilotMediaEntry, type PilotMediaIndex } from "../v2/pilot/media";
import type { MediaReviewRow, ReviewDecision, RightsStatus } from "./service";

export type MediaSeries = "P04" | "OCT" | "NOV" | "DEC" | "JAN" | "PILOT" | "P05B" | "OTHER";

export const SERIES_LABEL: Record<MediaSeries, string> = {
  P04: "Septembre 2026 (Phase 04)",
  OCT: "Octobre 2026",
  NOV: "Novembre 2026",
  DEC: "Décembre 2026",
  JAN: "Janvier 2027",
  PILOT: "Pilote (Phase 03)",
  P05B: "Communs (Phase 05-B)",
  OTHER: "Autre",
};

export type ProductionBlocker = "fixture_only" | "synthetic_placeholder" | "not_reviewed" | "review_not_passed" | "rights_gate_g4_open";

export type AdminMediaAsset = {
  mediaId: string;
  version: number;
  sha256: string;
  kind: "illustration" | "audio";
  mime: string;
  bytes: number;
  /** French alt text or transcript (editorial text, not personal data), truncated for the table. */
  label: string;
  widthPx: number | null;
  heightPx: number | null;
  durationMs: number | null;
  series: MediaSeries;
  synthetic: boolean;
  eligibility: string;
  /** Manifests (SHA-256) of this server's store that list this exact entry. */
  manifests: string[];
  review: MediaReviewRow | null;
  productionEligible: false;
  blockers: ProductionBlocker[];
};

const SYNTHETIC = /(^|-)(SYNTH|SYNTHETIC|DSP|PLACEHOLDER)(-|$)/;

export function mediaSeries(mediaId: string): MediaSeries {
  const seg = mediaId.split("-")[1] ?? "";
  return (["P04", "OCT", "NOV", "DEC", "JAN", "PILOT", "P05B"] as const).find((s) => s === seg) ?? "OTHER";
}

export function isSyntheticPlaceholder(mediaId: string): boolean {
  return SYNTHETIC.test(mediaId);
}

/**
 * Why an asset is not production-eligible. Never empty: the G4 rights gate is the owner's and stays open for every
 * asset in this console, so `productionEligible` is the constant false.
 */
export function productionBlockers(a: { mediaId: string; eligibility: string }, review: { decision: ReviewDecision } | null): ProductionBlocker[] {
  const out: ProductionBlocker[] = [];
  if (a.eligibility !== "invited_household_pilot") out.push("fixture_only");
  if (isSyntheticPlaceholder(a.mediaId)) out.push("synthetic_placeholder");
  if (!review) out.push("not_reviewed");
  else if (review.decision !== "content_review_passed") out.push("review_not_passed");
  out.push("rights_gate_g4_open");
  return out;
}

export const mediaKey = (mediaId: string, version: number, sha256: string) => `${mediaId}@${version}#${sha256}`;

function labelOf(e: PilotMediaEntry): string {
  const t = e.kind === "illustration" ? e.altFr : e.transcriptFr;
  const one = t.replace(/\s+/g, " ").trim();
  return one.length > 120 ? `${one.slice(0, 119)}…` : one;
}

type Loaded = { ok: true; indexes: readonly PilotMediaIndex[]; disputed: number } | { ok: false; reason: string };

async function loadIndexes(env: Readonly<Record<string, string | undefined>>): Promise<Loaded> {
  const store = await loadPilotFixtureStore(env);
  if (store !== null) return store.ok ? { ok: true, indexes: store.store.indexes, disputed: store.store.disputed.length } : { ok: false, reason: store.reason };
  const one = await loadPilotMediaIndex(env);
  return one.ok ? { ok: true, indexes: [one.index], disputed: 0 } : { ok: false, reason: one.reason };
}

export type AdminMediaInventory =
  | { ok: true; assets: AdminMediaAsset[]; manifests: { sha256: string | null; entries: number }[]; disputed: number }
  | { ok: false; reason: string };

export async function adminMediaInventory(reviews: readonly MediaReviewRow[], env: Readonly<Record<string, string | undefined>> = process.env): Promise<AdminMediaInventory> {
  const loaded = await loadIndexes(env);
  if (!loaded.ok) return loaded;
  const byKey = new Map<string, AdminMediaAsset>();
  const reviewOf = new Map(reviews.map((r) => [mediaKey(r.mediaId, r.mediaVersion, r.sha256), r]));
  for (const index of loaded.indexes) {
    for (const e of index.byRef.values()) {
      const key = mediaKey(e.mediaId, e.version, e.sha256);
      const seen = byKey.get(key);
      if (seen) {
        if (index.manifestSha256 && !seen.manifests.includes(index.manifestSha256)) seen.manifests.push(index.manifestSha256);
        continue;
      }
      const review = reviewOf.get(key) ?? null;
      byKey.set(key, {
        mediaId: e.mediaId,
        version: e.version,
        sha256: e.sha256,
        kind: e.kind,
        mime: e.mime,
        bytes: e.bytes,
        label: labelOf(e),
        widthPx: e.kind === "illustration" ? e.widthPx : null,
        heightPx: e.kind === "illustration" ? e.heightPx : null,
        durationMs: e.kind === "audio" ? e.durationMs : null,
        series: mediaSeries(e.mediaId),
        synthetic: isSyntheticPlaceholder(e.mediaId),
        eligibility: e.releaseEligibility,
        manifests: index.manifestSha256 ? [index.manifestSha256] : [],
        review,
        productionEligible: false,
        blockers: productionBlockers({ mediaId: e.mediaId, eligibility: e.releaseEligibility }, review),
      });
    }
  }
  const assets = [...byKey.values()].sort((a, b) => (a.mediaId < b.mediaId ? -1 : a.mediaId > b.mediaId ? 1 : a.version - b.version || (a.sha256 < b.sha256 ? -1 : 1)));
  for (const a of assets) a.manifests.sort();
  return { ok: true, assets, manifests: loaded.indexes.map((i) => ({ sha256: i.manifestSha256 ?? null, entries: i.byRef.size })), disputed: loaded.disputed };
}

export type MediaFilters = {
  kind: "illustration" | "audio" | null;
  series: MediaSeries | null;
  review: "none" | ReviewDecision | null;
  rights: RightsStatus | null;
  q: string | null;
  page: number;
};

export const MEDIA_PAGE = 50;

const one = (v: string | string[] | undefined): string | undefined => (typeof v === "string" ? v : undefined);

/** Strict query parsing: anything unexpected is ignored (no filter), never echoed. */
export function parseMediaFilters(sp: Record<string, string | string[] | undefined>): MediaFilters {
  const kind = one(sp.type);
  const series = one(sp.serie);
  const review = one(sp.revue);
  const rights = one(sp.droits);
  const q = one(sp.q);
  const page = Number(one(sp.page) ?? "1");
  return {
    kind: kind === "illustration" || kind === "audio" ? kind : null,
    series: series && series in SERIES_LABEL ? (series as MediaSeries) : null,
    review: review === "none" || review === "in_review" || review === "changes_requested" || review === "rejected" || review === "content_review_passed" ? review : null,
    rights: rights === "unknown" || rights === "evidence_requested" || rights === "evidence_received_pending_owner" || rights === "problem_reported" ? rights : null,
    q: q && /^[A-Za-z0-9-]{1,48}$/.test(q) ? q.toUpperCase() : null,
    page: Number.isInteger(page) && page >= 1 && page <= 10_000 ? page : 1,
  };
}

export function filterMedia(assets: readonly AdminMediaAsset[], f: MediaFilters): { rows: AdminMediaAsset[]; total: number; pages: number; page: number } {
  const all = assets.filter(
    (a) =>
      (!f.kind || a.kind === f.kind) &&
      (!f.series || a.series === f.series) &&
      (!f.q || a.mediaId.includes(f.q)) &&
      (!f.review || (f.review === "none" ? a.review === null : a.review?.decision === f.review)) &&
      (!f.rights || (a.review?.rights ?? "unknown") === f.rights),
  );
  const pages = Math.max(1, Math.ceil(all.length / MEDIA_PAGE));
  const page = Math.min(f.page, pages);
  return { rows: all.slice((page - 1) * MEDIA_PAGE, page * MEDIA_PAGE), total: all.length, pages, page };
}

/** The verified bytes of a digest of THIS server's store (preview for the reviewer), or null. Never throws. */
export async function adminMediaFile(sha256: string, env: Readonly<Record<string, string | undefined>> = process.env) {
  if (!/^[0-9a-f]{64}$/.test(sha256)) return null;
  const loaded = await loadIndexes(env);
  if (!loaded.ok) return null;
  for (const index of loaded.indexes) {
    if (!index.bySha.has(sha256)) continue;
    const f = await readPilotMediaFile(index, sha256);
    return f.ok ? f : null;
  }
  return null;
}

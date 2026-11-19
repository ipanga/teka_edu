/**
 * Phase 3E provenance of editorial content (migration 0022; root-bcd-final-design.md items 6-8).
 *
 * - EXECUTION SCOPE: where a revision was made and what its decision may mean. 'fictional_fixture'
 *   (the legacy Phase 3D fixtures, [FICTIF]); 'canonical_rehearsal' (canonical-shaped, explicitly
 *   SYNTHETIC content in a disposable database sealed for the rehearsal, decided by a SIMULATED
 *   'rehearsal_authorization'); 'canonical_local' (genuine local content, decided only by the
 *   genuine owner's 'owner_acceptance'). SQL derives it from the sealed database purpose and stamps
 *   it in every new canonical manifest; nothing here decides it.
 * - RESERVED MARKERS: the bracketed labels [FICTIF] and [ESSAI SYNTHÉTIQUE]. Genuine canonical
 *   content, assets, declarations and words never carry one; rehearsal content always carries
 *   [ESSAI SYNTHÉTIQUE] where SQL requires it and never [FICTIF]. The ordinary French adjective
 *   "fictif" (e.g. a pretend character in a story) is NOT a marker and stays allowed.
 * These helpers MIRROR the SQL rules for fast, readable 422 answers and for the data-derived UI
 * notices; SQL (teka_editorial_marker / teka_editorial_doc_marker and the 0022 guards) decides.
 *
 * OVH production readiness (migration 0023): 'canonical_production' is genuine content of the
 * dedicated production database teka_production, decided only by the genuine owner's
 * 'owner_acceptance' IN that database. It takes the canonical_local content rules (no reserved
 * marker, stated attribution) and never a fixture or rehearsal exception; a local, rehearsal or
 * fixture decision never counts for it (the manifest scope differs).
 */
export const EXECUTION_SCOPES = ["fictional_fixture", "canonical_rehearsal", "canonical_local", "canonical_production"] as const;
export type ExecutionScope = (typeof EXECUTION_SCOPES)[number];

/** The scopes of GENUINE content (owner_acceptance; no reserved marker; attribution stated). */
export const GENUINE_SCOPES = ["canonical_local", "canonical_production"] as const;
export type GenuineScope = (typeof GENUINE_SCOPES)[number];
export function isGenuineScope(scope: ExecutionScope | null | undefined): scope is GenuineScope {
  return scope === "canonical_local" || scope === "canonical_production";
}

export const REHEARSAL_LABEL = "[ESSAI SYNTHÉTIQUE]";
/** Required at the START of rehearsal titles, asset descriptions, declarations and owner words. */
export const REHEARSAL_PREFIX = `${REHEARSAL_LABEL} `;

/** Same patterns as SQL teka_editorial_marker (case-insensitive, inner spaces tolerated). */
const FIXTURE_MARKER = /\[\s*fictif\s*\]/i;
const ANY_MARKER = /\[\s*(fictif|essai\s+synth[éÉeE]tique)\s*\]/i;

export function hasReservedMarker(text: string | null | undefined, fixtureOnly = false): boolean {
  return (fixtureOnly ? FIXTURE_MARKER : ANY_MARKER).test(text ?? "");
}

/** Every string value of a JSON document, at every depth (SQL: jsonb_path_query 'strict $.**'). */
export function documentHasReservedMarker(doc: unknown, fixtureOnly = false): boolean {
  if (typeof doc === "string") return hasReservedMarker(doc, fixtureOnly);
  if (Array.isArray(doc)) return doc.some((x) => documentHasReservedMarker(x, fixtureOnly));
  if (doc !== null && typeof doc === "object") return Object.values(doc).some((x) => documentHasReservedMarker(x, fixtureOnly));
  return false;
}

/**
 * The execution scope a STORED manifest states (mirror of SQL teka_manifest_execution_scope): a
 * fictional manifest without the key is the legacy fixture scope; a canonical one names its scope;
 * anything else is null (invalid: shown as such, never guessed).
 */
export function manifestScope(manifest: unknown): ExecutionScope | null {
  if (manifest === null || typeof manifest !== "object" || Array.isArray(manifest)) return null;
  const m = manifest as Record<string, unknown>;
  if (m.contentOrigin === "fictional_fixture" && !("executionScope" in m)) return "fictional_fixture";
  if (m.contentOrigin === "canonical" && (m.executionScope === "canonical_local" || m.executionScope === "canonical_rehearsal" || m.executionScope === "canonical_production")) {
    return m.executionScope;
  }
  return null;
}

/** A title stored by SQL for rehearsal content (data-derived notice of family and print views). */
export function isRehearsalTitle(title: string | null | undefined): boolean {
  return typeof title === "string" && title.startsWith(REHEARSAL_PREFIX);
}

export type ScopeTextIssue = "rehearsal_label_required" | "reserved_marker";

/**
 * The scope rule for one free-text field: `labelled` fields (rehearsal declarations and words) must
 * START with the rehearsal label; every rehearsal text refuses [FICTIF]; every genuine
 * (canonical_local / canonical_production) text refuses both reserved markers. Fixture texts keep
 * their own Phase 3D [FICTIF] rules (SQL).
 */
export function scopeTextIssue(scope: ExecutionScope, text: string | null | undefined, labelled: boolean): ScopeTextIssue | null {
  if (text === null || text === undefined) return null;
  if (scope === "canonical_rehearsal") {
    if (labelled && !text.startsWith(REHEARSAL_PREFIX)) return "rehearsal_label_required";
    return hasReservedMarker(text, true) ? "rehearsal_label_required" : null;
  }
  if (isGenuineScope(scope)) return hasReservedMarker(text) ? "reserved_marker" : null;
  return null;
}

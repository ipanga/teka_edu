import { editorialPageMode } from "@/server/editorial/config";

/**
 * Honest environment notice (server-rendered). Default, fixture, rehearsal and any invalid
 * configuration: this build only runs locally with fictional data. In the validated
 * canonical_local mode (Phase 3E), the owner prepares lessons locally with their own adult
 * account; children's data stays fictional. Environment copy only, never authority: the sealed
 * SQL purpose and the role / MFA checks decide.
 */
export function LocalStrip() {
  // OVH production readiness: production is not a local test build, so no local strip is shown there (copy only;
  // authority stays with the validated configuration and the sealed SQL purpose).
  if (process.env.TEKA_ENV === "production") return null;
  const canonicalLocal = editorialPageMode() === "canonical_local";
  return (
    <p className="proto-strip">
      <span>
        <span className="dot" aria-hidden="true" />
        {canonicalLocal
          ? "Préparation éditoriale locale · compte adulte personnel · données d’enfants fictives uniquement"
          : "Version locale de test · utilisez uniquement des adresses et des données fictives"}
      </span>
    </p>
  );
}

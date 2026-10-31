import { editorialPageMode } from "@/server/editorial/config";

/**
 * Honest environment notice (server-rendered). Default, fixture, rehearsal and any invalid
 * configuration: this build only runs locally with fictional data. In the validated
 * canonical_local mode (Phase 3E), the owner prepares lessons locally with their own adult
 * account; children's data stays fictional. Environment copy only, never authority: the sealed
 * SQL purpose and the role / MFA checks decide.
 */
export function LocalStrip() {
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

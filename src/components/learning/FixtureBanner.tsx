import { Icon } from "@/components/ui/Icon";
import { isRehearsalTitle } from "@/shared/contracts/provenance";
import { FIXTURE_LABEL, REHEARSAL_LABEL_FR } from "@/shared/i18n/learning-fr";

/**
 * Provenance banner derived from the DATA (content_origin = fictional_fixture, R9): a fixture
 * lesson is a local test exercise, never an owner-approved lesson. Phase 3E: canonical-shaped
 * REHEARSAL content (a disposable database sealed canonical_rehearsal) is recognised from its stored
 * title, which SQL guarantees to start with « [ESSAI SYNTHÉTIQUE] » (migration 0022): it shows its own
 * notice on every family, pinned-session and print view. The same banner serves the draft preview
 * (before any decision) and the published views, so its wording never claims that a decision exists.
 * Genuine canonical content shows none.
 */
export function FixtureBanner({ origin, notice, title }: { origin: "canonical" | "fictional_fixture" | null; notice?: string | null; title?: string | null }) {
  if (origin === "canonical" && isRehearsalTitle(title)) {
    return (
      <div className="banner" role="note">
        <p>
          <Icon name="alert" /> <strong>{REHEARSAL_LABEL_FR}</strong> — leçon synthétique de répétition, jamais approuvée par la personne responsable du contenu : toute
          décision la concernant n’est qu’une simulation.
        </p>
      </div>
    );
  }
  if (origin !== "fictional_fixture") return null;
  return (
    <div className="banner" role="note">
      <p>
        <Icon name="alert" /> <strong>{FIXTURE_LABEL}</strong> — {notice ?? "leçon fictive, non approuvée par la propriétaire du contenu."}
      </p>
    </div>
  );
}

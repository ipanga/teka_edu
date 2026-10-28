import { Icon } from "@/components/ui/Icon";
import { FIXTURE_LABEL } from "@/shared/i18n/learning-fr";

/**
 * Provenance banner derived from the DATA (content_origin = fictional_fixture, R9): a fixture
 * lesson is a local test exercise, never an owner-approved lesson. Canonical content shows none.
 */
export function FixtureBanner({ origin, notice }: { origin: "canonical" | "fictional_fixture" | null; notice?: string | null }) {
  if (origin !== "fictional_fixture") return null;
  return (
    <div className="banner" role="note">
      <p>
        <Icon name="alert" /> <strong>{FIXTURE_LABEL}</strong> — {notice ?? "leçon fictive, non approuvée par la propriétaire du contenu."}
      </p>
    </div>
  );
}

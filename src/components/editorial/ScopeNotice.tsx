import { Icon } from "@/components/ui/Icon";
import type { ExecutionScope } from "@/shared/contracts/provenance";
import { SCOPE_LABEL } from "@/shared/i18n/editorial-fr";

/**
 * Phase 3E: the provenance of what the page shows, derived from the STORED revision data (its
 * manifest's execution scope), never from the environment. Fixture content keeps its [FICTIF] tag;
 * rehearsal content always shows a visible "synthetic, simulated decisions" notice (screen and
 * print); an invalid scope is shown as such, never guessed.
 */
export function ScopeTag({ scope }: { scope: ExecutionScope | null }) {
  if (scope === "fictional_fixture") return <span className="tag tag-clay">FICTIF</span>;
  if (scope === "canonical_rehearsal") return <span className="tag tag-clay">ESSAI SYNTHÉTIQUE</span>;
  if (scope === "canonical_local") return <span className="tag">Contenu réel local</span>;
  if (scope === "canonical_production") return <span className="tag">Contenu réel de production</span>;
  return <span className="tag tag-outline">Provenance non valable</span>;
}

/**
 * The A4 named page of a lesson preview (globals.css), from the STORED revision data: fixture
 * content keeps the Phase 3D « ed-fictif » page (FICTIF on every page); a canonical rehearsal
 * revision prints on « ed-essai » (ESSAI SYNTHÉTIQUE, simulated decision, on every page); genuine
 * canonical content and an invalid scope print on the ordinary A4 page.
 */
export function printPageClass(origin: "canonical" | "fictional_fixture", scope: ExecutionScope | null): "ed-print-fictif" | "ed-print-essai" | undefined {
  if (origin === "fictional_fixture") return "ed-print-fictif";
  if (scope === "canonical_rehearsal") return "ed-print-essai";
  return undefined;
}

export function ScopeNotice({ scope }: { scope: ExecutionScope | null }) {
  if (scope === "canonical_rehearsal") {
    return (
      <div className="notice notice-ochre" role="note">
        <Icon name="alert" />
        <div className="notice-body">
          <p>
            <strong>{SCOPE_LABEL.canonical_rehearsal}.</strong> Ce paquet est un essai de forme canonique, entièrement synthétique, dans une base de répétition isolée. Les
            décisions enregistrées ici sont des autorisations SIMULÉES : ce ne sont jamais des acceptations réelles par la personne responsable du contenu, ni une validation
            pédagogique humaine.
          </p>
        </div>
      </div>
    );
  }
  if (scope === null) {
    return (
      <div className="notice notice-danger" role="alert">
        <Icon name="alert" />
        <div className="notice-body">
          <p>Le manifeste de cette révision ne déclare pas de provenance valable : elle ne peut être ni présentée ni décidée.</p>
        </div>
      </div>
    );
  }
  return null;
}

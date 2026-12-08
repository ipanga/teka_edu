/**
 * TEKA-V2-P07B « Mes enfants » cards of a V2 family (server component). One card per readable active child: the same
 * animal portrait as « Qui joue ? » (same position rule), the preferred name, the V2 class (never the V1 level), one
 * primary action (« Jouer ») and the child's calendar, library, progress and, for the owner, profile settings.
 * The artwork is read through a dynamic import: this module is also imported by V1 pages, which never render it.
 */
import Link from "next/link";
import { Icon } from "@/components/ui/Icon";
import { GRADE_LABEL_FR } from "@/components/v2/pilot-family/copy";
import { familyHref } from "@/shared/links";

export type V2ChildCard = { id: string; name: string; grade: "PS" | "MS" | "GS" | null };

function initialOf(name: string): string {
  return (Array.from(name)[0] ?? "?").toLocaleUpperCase("fr-FR");
}

export async function V2ChildCards({ cards, canManage, householdId }: { cards: V2ChildCard[]; canManage: boolean; householdId: string }) {
  const { loadChooserArt } = await import("@/components/v2/pilot-family/chooser-art");
  const art = await loadChooserArt();
  const href = (path: string) => familyHref(path, householdId);
  return (
    <ul className="kid-grid v2-kids" role="list">
      {cards.map((c, i) => {
        const portrait = art.portraits.length > 0 ? (art.portraits[i % art.portraits.length] ?? null) : null;
        return (
          <li key={c.id} className="card kid-card v2-kid" aria-labelledby={`k-${c.id}`}>
            <div className="kid-head">
              {portrait ? (
                <img className="v2-kid__portrait" src={portrait.src} alt="" width={64} height={64} draggable={false} />
              ) : (
                <span className="v2-kid__portrait v2-kid__initial" aria-hidden="true">
                  {initialOf(c.name)}
                </span>
              )}
              <div>
                <h2 id={`k-${c.id}`}>{c.name}</h2>
                <p className="kid-id">{c.grade ? GRADE_LABEL_FR[c.grade] : "Classe à choisir"}</p>
              </div>
            </div>
            <Link className="btn btn-primary btn-lg" href={href(`/app/pilote/${c.id}`)}>
              <Icon name="play" />
              {c.grade ? "Jouer" : "Choisir la classe"}
              <span className="sr-only"> avec {c.name}</span>
            </Link>
            <div className="v2-kid__links">
              <Link className="btn btn-quiet" href={href(`/app/pilote/calendrier?enfant=${c.id}`)}>
                <Icon name="calendar" />
                Calendrier<span className="sr-only"> de {c.name}</span>
              </Link>
              <Link className="btn btn-quiet" href={href(`/app/pilote/${c.id}/bibliotheque`)}>
                <Icon name="book" />
                Bibliothèque<span className="sr-only"> de {c.name}</span>
              </Link>
              <Link className="btn btn-quiet" href={href(`/app/pilote/progression?enfant=${c.id}`)}>
                <Icon name="chart" />
                Progression<span className="sr-only"> de {c.name}</span>
              </Link>
              {canManage ? (
                <Link className="btn btn-quiet" href={href(`/app/enfants/${c.id}/modifier`)}>
                  <Icon name="edit" />
                  Modifier le profil<span className="sr-only"> de {c.name}</span>
                </Link>
              ) : null}
            </div>
          </li>
        );
      })}
    </ul>
  );
}

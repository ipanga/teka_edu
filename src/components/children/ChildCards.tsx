"use client";

import Link from "next/link";
import { useState } from "react";
import { Icon } from "@/components/ui/Icon";
import { familyHref } from "@/shared/links";
import { ChildAvatar } from "./ChildAvatar";

/** Server-prepared, already formatted card data (no date formatting in the browser). */
export type ChildCardData = {
  id: string;
  name: string;
  level: "PS" | "GS" | null;
  levelLabel: string;
  yearLabel: string;
  startLabel: string;
  archivedLabel: string | null;
};

/**
 * « Mes enfants » cards. Phones (< 760 px, Phase 2B UX-03): a compact chooser, one 44 px
 * pill per child (aria-pressed), and only the chosen child's card, so the next action is
 * above the tab bar. Wider screens: every card side by side (the chooser is hidden).
 * The choice lives in memory only. Each card is one child id: two siblings with the same
 * name or level are two cards.
 */
export function ChildCards({ cards, canManage, householdId }: { cards: ChildCardData[]; canManage: boolean; householdId: string }) {
  const [selected, setSelected] = useState(cards[0]?.id ?? null);
  const choose = cards.length > 1;
  return (
    <div className="stack">
      {choose ? (
        <div className="kid-chooser" role="group" aria-label="Enfant affiché">
          {cards.map((c) => (
            <button key={c.id} type="button" aria-pressed={selected === c.id} onClick={() => setSelected(c.id)}>
              <ChildAvatar name={c.name} level={c.level} size="xs" />
              {c.name}
              <span className="sr-only">, {c.levelLabel}</span>
            </button>
          ))}
        </div>
      ) : null}
      <div className={choose ? "kid-grid kid-grid-choose" : "kid-grid"}>
        {cards.map((c) => (
          <article key={c.id} className={`card kid-card${selected === c.id ? " is-selected" : ""}`} aria-labelledby={`k-${c.id}`}>
            <div className="kid-head">
              <ChildAvatar name={c.name} level={c.level} archived={c.archivedLabel !== null} />
              <div>
                <h2 id={`k-${c.id}`}>{c.name}</h2>
                <p className="kid-id">
                  {c.levelLabel} · {c.yearLabel}
                </p>
              </div>
            </div>
            <dl className="kv-table">
              <dt>Début avec Teka</dt>
              <dd>{c.startLabel}</dd>
              {c.archivedLabel ? (
                <>
                  <dt>Archivé le</dt>
                  <dd>{c.archivedLabel}</dd>
                </>
              ) : null}
            </dl>
            <div className="row">
              <Link className="btn btn-secondary" href={familyHref(`/app/enfants/${c.id}`, householdId)}>
                Voir le profil<span className="sr-only"> de {c.name}</span>
              </Link>
              {c.archivedLabel ? null : (
                <Link className="btn btn-quiet" href={familyHref(`/app/aujourdhui?enfant=${c.id}`, householdId)}>
                  <Icon name="sun" />
                  Séance du jour<span className="sr-only"> de {c.name}</span>
                </Link>
              )}
              <Link className="btn btn-quiet" href={familyHref(`/app/enfants/${c.id}/progression`, householdId)}>
                Progression<span className="sr-only"> de {c.name}</span>
              </Link>
              {canManage ? (
                <Link className="btn btn-quiet" href={familyHref(`/app/enfants/${c.id}/modifier`, householdId)}>
                  <Icon name="edit" />
                  Gérer le profil<span className="sr-only"> de {c.name}</span>
                </Link>
              ) : null}
            </div>
          </article>
        ))}
      </div>
    </div>
  );
}

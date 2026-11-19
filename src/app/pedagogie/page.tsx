import type { Metadata } from "next";
import Link from "next/link";
import { CreatePackageForm } from "@/components/editorial/ReviewForms";
import { AvailabilityText, EditorialShell, EdTitle } from "@/components/editorial/EditorialShell";
import { ScopeTag } from "@/components/editorial/ScopeNotice";
import { guideOfCard, TONE_PILL, type StageLinks } from "@/components/editorial/WorkflowGuide";
import { StaffAreaPage } from "@/components/shell/StaffAreaDenied";
import { Icon } from "@/components/ui/Icon";
import { monthSlots, packageCards, type PackageCard } from "@/server/editorial/views";
import { withEditorialPage } from "@/server/pages/editorial";
import { ATTRIBUTION_SHORT, DECISION_LABEL, GATE_LABEL, monthFr, OUTCOME_LABEL, STATE_LABEL, VISIBILITY_LABEL } from "@/shared/i18n/editorial-fr";

export const metadata: Metadata = { title: "Administration pédagogique" };

const accepted = (p: PackageCard | undefined) => !!p?.latest?.decision && p.latest.decision !== "rejected";
const DECLARED = ["pedagogical", "linguistic", "media"] as const;

/**
 * Monthly packages (ADMINISTRATION_UX §3): every month of the sealed 2026-2027 projection with its
 * eligible slots, the package and its latest revision. The next month is offered for creation
 * only after the previous month's acceptance (SQL enforces it: month_not_started); nothing is
 * generated automatically. Closed area unless the explicit fixture mode and SQL roles allow it.
 */
export default async function EditorialHome() {
  const page = await withEditorialPage(async ({ tx }) => ({ months: await monthSlots(tx), packages: await packageCards(tx) }));
  if (page.kind === "closed") return <StaffAreaPage area="pedagogie" />;
  const { months, packages } = page.data;
  const admin = page.roles.includes("pedagogical_admin");
  const byMonth = new Map(packages.map((p) => [p.month, p]));
  // The one month that may be created now: the first one without a package, if it is the first
  // month or its predecessor is accepted on its latest revision (SQL decides on submit).
  const firstFree = months.findIndex((m) => !byMonth.has(m.month));
  const candidate = firstFree >= 0 && (firstFree === 0 || accepted(byMonth.get(months[firstFree - 1]!.month))) ? months[firstFree]!.month : null;
  // Admin UX: months with a package, plus the first month without one (creatable or waiting), stay
  // cards; every later month without a package folds into one disclosure (less scrolling).
  const shown = months.filter((m, i) => byMonth.has(m.month) || i === firstFree);
  const later = months.filter((m, i) => !byMonth.has(m.month) && i !== firstFree);
  const links = (c: PackageCard): StageLinks => {
    const rev = c.latest ? `/pedagogie/revision/${c.latest.revisionId}` : `/pedagogie/paquet/${c.packageId}`;
    return {
      import: `/pedagogie/paquet/${c.packageId}#importer`,
      review: `${rev}#par-date`,
      qa: `${rev}#controles`,
      prepare: `${rev}#circuit`,
      decision: `${rev}#decision`,
      publication: `${rev}#publication`,
    };
  };
  const todo = packages.map((card) => ({ card, guide: guideOfCard(card, page.roles) })).filter((x) => x.guide.next.actor === "you");
  return (
    <EditorialShell roles={page.roles} actor={page.actor.userId} scope={page.scope}>
      <div className="page-head">
        <p className="eyebrow">Année scolaire 2026-2027 · petite et grande section</p>
        <EdTitle>Paquets mensuels</EdTitle>
        <p className="lede">
          Les leçons s’écrivent un mois à la fois, petite et grande section ensemble. Le mois suivant ne commence qu’après l’acceptation du mois en cours : rien n’est généré
          automatiquement.
        </p>
      </div>
      {/* Phase 3E: the notice follows the SQL class of this database (the request's scope), never an environment banner alone; each package also shows its own stored provenance. */}
      <div className="notice notice-ochre" role="note">
        <Icon name="info" />
        <div className="notice-body">
          {page.scope === "fictional_fixture" ? (
            <p>
              Ici, tout est <strong>FICTIF</strong> : environnement de test jetable, leçons de démonstration marquées « [FICTIF] ». Une décision enregistrée ici est une autorisation de
              test fictive, jamais l’acceptation réelle d’un mois par la personne responsable du contenu. La publication en production demande toujours une autorisation séparée.
            </p>
          ) : page.scope === "canonical_rehearsal" ? (
            <p>
              Ici, tout est une <strong>RÉPÉTITION SYNTHÉTIQUE</strong> : base de répétition isolée, guides de forme canonique marqués « [ESSAI SYNTHÉTIQUE] ». Une décision enregistrée
              ici est une autorisation SIMULÉE, jamais l’acceptation réelle d’un mois par la personne responsable du contenu. La publication en production demande toujours une
              autorisation séparée.
            </p>
          ) : page.scope === "canonical_production" ? (
            <p>
              Espace de <strong>production</strong> du contenu réel. Seule la personne responsable du contenu, connectée avec son propre compte et sa vérification en deux étapes, peut
              accepter un mois, ici et dans l’ordre du calendrier ; ses mots sont enregistrés tels quels. Une acceptation faite dans un environnement local ne compte jamais ici.
            </p>
          ) : (
            <p>
              Espace local du <strong>contenu réel</strong>. Seule la personne responsable du contenu, connectée avec son propre compte et sa vérification en deux étapes, peut accepter un
              mois ; ses mots sont enregistrés tels quels. La publication en production demande toujours une autorisation séparée.
            </p>
          )}
        </div>
      </div>
      {/* Admin UX: what THIS adult's role can do now, across months (a presentation; SQL decides). */}
      <section className="card stack ed-todo" aria-labelledby="todo-h">
        <h2 id="todo-h">À faire maintenant</h2>
        {todo.length === 0 && !(candidate && admin) ? (
          <p className="small">Rien n’attend votre rôle pour l’instant. Les étapes des autres rôles restent visibles mois par mois ci-dessous.</p>
        ) : (
          <ul className="ed-list">
            {candidate && admin ? (
              <li className="ed-list-row">
                <a href={`#mois-${candidate}`}>
                  <strong>{monthFr(candidate)}</strong> · Créer le paquet du mois
                </a>
              </li>
            ) : null}
            {todo.map(({ card, guide }) => (
              <li key={card.packageId} className="ed-list-row">
                <Link href={links(card)[guide.next.stage]}>
                  <strong>{monthFr(card.month)}</strong> · {guide.next.title}
                </Link>
                {guide.blockers.length > 0 ? <span className="small muted"> · {guide.blockers.length} point(s) bloquant(s)</span> : null}
              </li>
            ))}
          </ul>
        )}
      </section>
      <ul className="ed-months" aria-label="Mois de l’année scolaire">
        {shown.map((m) => {
          const p = byMonth.get(m.month);
          const l = p?.latest;
          const g = p ? guideOfCard(p, page.roles) : null;
          return (
            <li key={m.month} className="card ed-month" id={`mois-${m.month}`}>
              <div className="ed-month-head">
                <h2>{monthFr(m.month)}</h2>
                <span className="small muted">
                  {m.PS} créneaux PS · {m.GS} créneaux GS
                </span>
              </div>
              {p && g ? (
                <div className="stack">
                  <p className="row">
                    {l?.state ? <span className={`pill ${TONE_PILL[g.tone]}`}>{STATE_LABEL[l.state]}</span> : <span className="pill pill-muted">Aucune révision</span>}
                    {p.contentOrigin === "fictional_fixture" ? <span className="tag tag-clay">FICTIF</span> : l ? <ScopeTag scope={p.executionScope} /> : null}
                    <span className="small muted">
                      {p.revisionCount} révision{p.revisionCount > 1 ? "s" : ""}
                      {l ? ` · dernière n°${l.revisionNo}` : ""}
                    </span>
                  </p>
                  {l ? (
                    <dl className="ed-facts-grid small">
                      <dt>Couverture</dt>
                      <dd>
                        {p.levels.map((lv) => `${lv} ${l.lessonCount[lv] ?? 0} / ${m[lv]}`).join(" · ")}
                      </dd>
                      <dt>Contrôle technique</dt>
                      <dd>{l.gates.technical ? OUTCOME_LABEL[l.gates.technical.outcome] : "Non calculé"}</dd>
                      <dt>Déclarations</dt>
                      <dd>
                        {DECLARED.map((k) => {
                          const x = l.gates[k];
                          return `${GATE_LABEL[k]} : ${x ? `${OUTCOME_LABEL[x.outcome].toLowerCase()}${x.attribution ? ` (${ATTRIBUTION_SHORT[x.attribution]})` : ""}` : "à déclarer"}`;
                        }).join(" · ")}
                      </dd>
                      <dt>Remarques bloquantes</dt>
                      <dd>{l.openBlocking === 0 ? "Aucune ouverte" : `${l.openBlocking} ouverte(s)`}</dd>
                      <dt>Décision</dt>
                      <dd>{l.decision ? DECISION_LABEL[l.decision] : "Aucune décision"}</dd>
                      <dt>Publication locale</dt>
                      <dd>
                        {l.decision && l.decision !== "rejected" ? `${l.visibility === "hidden" && l.madeVisible ? "rendue visible ensuite" : VISIBILITY_LABEL[l.visibility ?? "hidden"]} · ` : ""}
                        <AvailabilityText available={l.availableNow} everPublished={l.everPublished} />
                      </dd>
                    </dl>
                  ) : null}
                  <div className={`ed-month-next is-${g.next.actor}`}>
                    <p className="small">
                      <strong>Prochaine étape :</strong> {g.next.title}
                      {g.next.actor === "you" ? <span className="tag ed-you">Pour votre rôle</span> : null}
                    </p>
                  </div>
                  <p className="row">
                    {l ? (
                      <Link className={`btn btn-sm ${g.next.actor === "you" ? "btn-primary" : "btn-secondary"}`} href={`/pedagogie/revision/${l.revisionId}`}>
                        Ouvrir la révision n°{l.revisionNo}
                      </Link>
                    ) : null}
                    <Link className={`btn btn-sm ${l ? "btn-quiet" : "btn-secondary"}`} href={`/pedagogie/paquet/${p.packageId}`}>
                      Ouvrir le paquet {p.packageId}
                    </Link>
                  </p>
                </div>
              ) : m.month === candidate ? (
                admin ? (
                  <CreatePackageForm month={m.month} />
                ) : (
                  <p className="small muted">Aucun paquet. Sa création revient à l’administration pédagogique.</p>
                )
              ) : (
                <p className="small muted">Aucun paquet. En attente de l’acceptation du mois précédent.</p>
              )}
            </li>
          );
        })}
      </ul>
      {later.length > 0 ? (
        <details className="disclosure ed-later">
          <summary>
            Mois suivants ({later.length}) : en attente de l’acceptation des mois précédents
            <Icon name="down" />
          </summary>
          <ul className="list-plain small disclosure-body">
            {later.map((m) => (
              <li key={m.month}>
                <strong className="ed-cap">{monthFr(m.month)}</strong> · {m.PS} créneaux PS · {m.GS} créneaux GS · aucun paquet
              </li>
            ))}
          </ul>
        </details>
      ) : null}
    </EditorialShell>
  );
}

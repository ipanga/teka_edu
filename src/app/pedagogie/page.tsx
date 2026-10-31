import type { Metadata } from "next";
import Link from "next/link";
import { CreatePackageForm } from "@/components/editorial/ReviewForms";
import { AvailabilityText, EditorialShell, EdTitle } from "@/components/editorial/EditorialShell";
import { ScopeTag } from "@/components/editorial/ScopeNotice";
import { StaffAreaPage } from "@/components/shell/StaffAreaDenied";
import { Icon } from "@/components/ui/Icon";
import { monthSlots, packageCards, type PackageCard } from "@/server/editorial/views";
import { withEditorialPage } from "@/server/pages/editorial";
import { DECISION_LABEL, monthFr, STATE_LABEL, VISIBILITY_LABEL } from "@/shared/i18n/editorial-fr";

export const metadata: Metadata = { title: "Administration pédagogique" };

const accepted = (p: PackageCard | undefined) => !!p?.latest?.decision && p.latest.decision !== "rejected";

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
          ) : (
            <p>
              Espace local du <strong>contenu réel</strong>. Seule la personne responsable du contenu, connectée avec son propre compte et sa vérification en deux étapes, peut accepter un
              mois ; ses mots sont enregistrés tels quels. La publication en production demande toujours une autorisation séparée.
            </p>
          )}
        </div>
      </div>
      <ul className="ed-months" aria-label="Mois de l’année scolaire">
        {months.map((m) => {
          const p = byMonth.get(m.month);
          const l = p?.latest;
          return (
            <li key={m.month} className="card ed-month">
              <div className="ed-month-head">
                <h2>{monthFr(m.month)}</h2>
                <span className="small muted">
                  {m.PS} créneaux PS · {m.GS} créneaux GS
                </span>
              </div>
              {p ? (
                <div className="stack">
                  <p className="row">
                    {l?.state ? <span className={`pill ${l.state === "published_local" ? "pill-ok" : "pill-warn"}`}>{STATE_LABEL[l.state]}</span> : null}
                    {p.contentOrigin === "fictional_fixture" ? <span className="tag tag-clay">FICTIF</span> : l ? <ScopeTag scope={p.executionScope} /> : null}
                    <span className="small muted">
                      {p.revisionCount} révision{p.revisionCount > 1 ? "s" : ""}
                      {l ? ` · dernière n°${l.revisionNo}` : ""}
                    </span>
                  </p>
                  {l?.decision ? (
                    <p className="small">
                      {DECISION_LABEL[l.decision]} · {l.visibility === "hidden" && l.madeVisible ? "rendue visible ensuite" : VISIBILITY_LABEL[l.visibility ?? "hidden"]} ·{" "}
                      <AvailabilityText available={l.availableNow} everPublished={l.everPublished} />
                    </p>
                  ) : null}
                  <p>
                    <Link className="btn btn-secondary btn-sm" href={`/pedagogie/paquet/${p.packageId}`}>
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
                <p className="small muted">
                  Aucun paquet. {firstFree >= 0 && months.findIndex((x) => x.month === m.month) > firstFree ? "Il attend l’acceptation des mois précédents." : "En attente de l’acceptation du mois précédent."}
                </p>
              )}
            </li>
          );
        })}
      </ul>
    </EditorialShell>
  );
}

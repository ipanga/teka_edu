"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/Button";
import { Notice } from "@/components/ui/Notice";
import { observationPageShape } from "@/shared/contracts/learning-responses";
import { isEffectiveAsOf, type ObservationView } from "@/shared/contracts/observation";
import { dayFr, instantFr, plural } from "@/shared/format-fr";
import { COMPREHENSION_LABEL, CONCEPT_LABEL, EVIDENCE_LABEL, HELP_LABEL, NOT_OBSERVED, OBSERVATION_KIND_LABEL, PRODUCTION_LABEL } from "@/shared/i18n/learning-fr";
import { ObservationForm } from "./ObservationForm";
import { incompleteFr, usePagedHistory } from "./usePagedHistory";

const PAGE = observationPageShape.transform((p) => ({ items: p.observations, nextCursor: p.nextCursor, totalRecords: p.totalRecords }));
const keyOf = (o: ObservationView) => o.observationId;

const dim = (v: string, labels: Record<string, string>) => (v === "not_observed" ? NOT_OBSERVED : labels[v]);

/**
 * The correction line of one record, qualified by the selected period's end (`asOf`): a
 * correction DATED on or before asOf replaces the record as of asOf (not counted); a correction
 * dated AFTER asOf does not (the record is counted as of asOf) even though it is replaced today.
 * The accepted as-of rule (isEffectiveAsOf) decides; this only words it without contradiction.
 */
function correctionLine(o: ObservationView, asOf: string): string | null {
  const by = o.supersededBy;
  if (!by) return null;
  if (by.observedOn <= asOf) return `Remplacée par la correction du ${dayFr(by.observedOn)} : conservée dans l’historique, non comptée au ${dayFr(asOf)}.`;
  return `Corrigée plus tard (correction du ${dayFr(by.observedOn)}, après le ${dayFr(asOf)}) : comptée au ${dayFr(asOf)} ; remplacée depuis, conservée dans l’historique.`;
}

/**
 * C14: the COMPLETE immutable observation history of the period (every page, each row
 * validated), with the correction links: « Correction de l’observation du … » and the
 * replacement line qualified by the period's end (correctionLine). « Comptée au … » says
 * whether the record is effective at the selected period's end (the figures above), which can
 * differ from today's state; the replaced style is used only when it is NOT counted as of then.
 * A recording adult may correct the current head of a chain (a NEW record).
 */
export function ObservationHistory({
  childId,
  from,
  to,
  domain,
  asOf,
  today,
  canCorrect,
  refreshToken,
}: {
  childId: string;
  from: string | null;
  to: string | null;
  domain: string | null;
  asOf: string;
  today: string;
  canCorrect: boolean;
  /** Changes when the server's figures change (another form saved): reload IN PLACE. */
  refreshToken: string;
}) {
  const router = useRouter();
  const q = new URLSearchParams();
  if (from) q.set("from", from);
  if (to) q.set("to", to);
  if (domain) q.set("domain", domain);
  const base = `/api/v1/children/${childId}/observations${q.size ? `?${q}` : ""}`;
  const h = usePagedHistory<ObservationView>(base, PAGE, keyOf);
  const [correcting, setCorrecting] = useState<string | null>(null);
  // C4-PENDING-CORRECTION-COUNT-REMOUNT: a new record saved elsewhere on the page reloads the
  // rows without remounting this component, so an open correction (draft, or an intent whose
  // outcome is unknown, frozen with its key and body) is never silently dropped.
  const { reload } = h;
  const seenToken = useRef(refreshToken);
  useEffect(() => {
    if (seenToken.current === refreshToken) return;
    seenToken.current = refreshToken;
    void reload();
  }, [refreshToken, reload]);
  if (h.status === "loading")
    return (
      <div className="stack" aria-busy="true">
        <p className="muted">Chargement de l’historique des observations…</p>
        <div className="skel skel-line" />
      </div>
    );
  if (h.status === "error")
    return (
      <div className="error-state" role="alert">
        <h2>L’historique des observations n’a pas pu être chargé</h2>
        <Button variant="secondary" onClick={() => void h.reload()}>
          Réessayer
        </Button>
      </div>
    );
  if (h.items.length === 0 && !h.incomplete) return <p className="muted">Aucune observation dans cette période. Rien n’est déduit des séances : seules des observations datées s’affichent ici.</p>;
  const effective = h.items.filter((o) => isEffectiveAsOf(o, asOf)).length;
  return (
    <div className="stack">
      {h.incomplete ? (
        <Notice tone="ochre" icon="alert" role="status">
          <p>
            {h.items.length} enregistrement(s) affiché(s) sur {h.total} annoncé(s) : {incompleteFr(h.incomplete)}. La liste n’est peut-être pas complète.
          </p>
          <Button variant="secondary" className="btn-sm" loading={h.refreshing} onClick={() => void h.reload()}>
            Recharger l’historique
          </Button>
        </Notice>
      ) : (
        <p className="small muted">
          {plural(h.total, "enregistrement", "enregistrements")} dans l’historique complet de la période, tous affichés, dont {effective} compté{effective > 1 ? "s" : ""} au {dayFr(asOf)}.
        </p>
      )}
      {h.refreshFailed ? (
        <p className="small field-error" role="status">
          Le rechargement a échoué : la liste ci-dessous est celle chargée précédemment.
        </p>
      ) : null}
      <ul className="list-plain" aria-label="Observations">
        {h.items.map((o) => {
          const counted = isEffectiveAsOf(o, asOf);
          const line = correctionLine(o, asOf);
          return (
            <li key={o.observationId} className={`obs-row${counted ? "" : " is-superseded"}`}>
              <div className="row">
                <strong>{dayFr(o.observedOn)}</strong>
                <span className="tag tag-outline">{OBSERVATION_KIND_LABEL[o.kind]}</span>
                <span className="tag">{EVIDENCE_LABEL[o.evidenceScope]}</span>
                {counted ? <span className="pill pill-ok">Comptée au {dayFr(asOf)}</span> : <span className="pill pill-muted">Non comptée au {dayFr(asOf)}</span>}
              </div>
              <p>
                {o.objectiveFr} <span className="small muted">({o.competencyId})</span>
              </p>
              <dl className="obs-dims">
                <div>
                  <dt>La notion</dt>
                  <dd>{dim(o.concept, CONCEPT_LABEL)}</dd>
                </div>
                <div>
                  <dt>Compréhension du français</dt>
                  <dd>{dim(o.comprehension, COMPREHENSION_LABEL)}</dd>
                </div>
                <div>
                  <dt>Expression en français</dt>
                  <dd>{dim(o.production, PRODUCTION_LABEL)}</dd>
                </div>
                <div>
                  <dt>Seul ou avec aide</dt>
                  <dd>{dim(o.help, HELP_LABEL)}</dd>
                </div>
              </dl>
              {o.note ? <p className="obs-note">« {o.note} »</p> : null}
              <ul className="dates">
                <li>Enregistrée le {instantFr(o.recordedAt)}</li>
                {o.supersedes ? <li>Correction de l’observation du {dayFr(o.supersedes.observedOn)}</li> : null}
                {line ? <li>{line}</li> : null}
              </ul>
              {canCorrect && o.current && correcting !== o.observationId ? (
                <div className="row">
                  <Button variant="secondary" className="btn-sm" onClick={() => setCorrecting(o.observationId)}>
                    Corriger
                  </Button>
                </div>
              ) : null}
              {canCorrect && correcting === o.observationId ? (
                <ObservationForm
                  childId={childId}
                  today={today}
                  competencies={[]}
                  suggested={[]}
                  sessionId={null}
                  correction={{
                    observationId: o.observationId,
                    competencyId: o.competencyId,
                    objectiveFr: o.objectiveFr,
                    domain: o.domain,
                    languageGuard: o.guards.language,
                    contextGuard: o.guards.context,
                    observedOn: o.observedOn,
                    kind: o.kind,
                    sessionId: o.sessionId,
                    concept: o.concept,
                    comprehension: o.comprehension,
                    production: o.production,
                    help: o.help,
                    evidenceScope: o.evidenceScope,
                    note: o.note,
                  }}
                  onSaved={() => {
                    setCorrecting(null);
                    void h.reload();
                    router.refresh();
                  }}
                  onVerify={() => void h.reload()}
                  onCancel={() => setCorrecting(null)}
                />
              ) : null}
            </li>
          );
        })}
      </ul>
    </div>
  );
}

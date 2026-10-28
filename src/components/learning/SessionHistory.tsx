"use client";

import Link from "next/link";
import { Button } from "@/components/ui/Button";
import { Notice } from "@/components/ui/Notice";
import { LEVEL_LABEL } from "@/shared/contracts/children";
import type { SessionSummary } from "@/shared/contracts/learning";
import { sessionPageShape } from "@/shared/contracts/learning-responses";
import { dayFr, instantFr, kinshasaDay, plural } from "@/shared/format-fr";
import { SESSION_STATUS_LABEL } from "@/shared/i18n/learning-fr";
import { familyHref } from "@/shared/links";
import { incompleteFr, usePagedHistory } from "./usePagedHistory";

const PAGE = sessionPageShape.transform((p) => ({ items: p.sessions, nextCursor: p.nextCursor, totalRecords: p.totalRecords }));
const keyOf = (s: SessionSummary) => s.sessionId;

/**
 * The child's COMPLETE session history, every page (newest start first): planned lesson date,
 * the recorded session day(s) (start, pause, resume or activity: NOT a claim that anything was
 * done that day), the ingestion day when it differs, « à la place de… », blocks done / skipped,
 * declared time (« — » when none, never 0), status, and previous enrollments labelled.
 */
export function SessionHistory({ childId, householdId, from, to, currentEnrollmentId }: { childId: string; householdId: string; from: string | null; to: string | null; currentEnrollmentId: string | null }) {
  const q = new URLSearchParams();
  if (from) q.set("from", from);
  if (to) q.set("to", to);
  const base = `/api/v1/children/${childId}/sessions${q.size ? `?${q}` : ""}`;
  const h = usePagedHistory<SessionSummary>(base, PAGE, keyOf);
  if (h.status === "loading")
    return (
      <div className="stack" aria-busy="true">
        <p className="muted">Chargement de l’historique des séances…</p>
        <div className="skel skel-line" />
        <div className="skel skel-line" />
      </div>
    );
  if (h.status === "error")
    return (
      <div className="error-state" role="alert">
        <h2>L’historique n’a pas pu être chargé</h2>
        <Button variant="secondary" onClick={() => void h.reload()}>
          Réessayer
        </Button>
      </div>
    );
  if (h.items.length === 0 && !h.incomplete) return <p className="muted">Aucune séance dans cette période.</p>;
  return (
    <div className="stack">
      {h.incomplete ? (
        <Notice tone="ochre" icon="alert" role="status">
          <p>
            {h.items.length} séance(s) affichée(s) sur {h.total} annoncée(s) : {incompleteFr(h.incomplete)}. La liste n’est peut-être pas complète.
          </p>
          <Button variant="secondary" className="btn-sm" loading={h.refreshing} onClick={() => void h.reload()}>
            Recharger l’historique
          </Button>
        </Notice>
      ) : (
        <p className="small muted">{plural(h.total, "séance", "séances")}, toutes affichées.</p>
      )}
      <ul className="history">
        {h.items.map((s) => {
          const ingested = s.ingestedTo ? kinshasaDay(s.ingestedTo) : null;
          const late = ingested !== null && !s.actualDates.includes(ingested);
          return (
            <li key={s.sessionId}>
              <div className="stack">
                <strong>{s.lessonTitle ?? `Leçon du ${dayFr(s.plannedDate)}`}</strong>
                <ul className="dates">
                  <li>
                    Prévue le <b>{dayFr(s.plannedDate)}</b>
                  </li>
                  <li>
                    {s.actualDates.length > 1 ? "Jours de séance" : "Jour de séance"} : <b>{s.actualDates.map(dayFr).join(", ")}</b>
                  </li>
                  {s.usedInsteadOf ? <li>à la place de la leçon du {dayFr(s.usedInsteadOf)}</li> : null}
                  {late && s.ingestedTo ? <li>enregistrée le {instantFr(s.ingestedTo)}</li> : null}
                  <li>{LEVEL_LABEL[s.level]}</li>
                  {currentEnrollmentId !== null && s.enrollmentId !== currentEnrollmentId ? <li>inscription précédente</li> : null}
                </ul>
                <ul className="act-dots" aria-label={`${s.done.length} activité(s) faite(s) sur ${s.activityCount}`}>
                  {Array.from({ length: s.activityCount }, (_, i) => i + 1).map((i) => (
                    <li key={i} className={s.done.includes(i) ? "done" : s.skipped.includes(i) ? "skip" : undefined} aria-hidden="true">
                      {i}
                    </li>
                  ))}
                </ul>
                <span className="small muted">
                  {plural(s.done.length, "activité faite", "activités faites")} sur {s.activityCount} · Temps déclaré : {s.selfReportedMinutes === null ? "— (non déclaré)" : `${s.selfReportedMinutes} min`}
                </span>
              </div>
              <div className="stack">
                <span className={`pill ${s.status === "completed" ? "pill-ok" : s.status === "ended_partial" ? "pill-muted" : "pill-warn"}`}>{SESSION_STATUS_LABEL[s.status]}</span>
                <Link className="btn btn-quiet btn-sm" href={familyHref(`/app/enfants/${childId}/seance/${s.sessionId}`, householdId)}>
                  Ouvrir
                </Link>
              </div>
            </li>
          );
        })}
      </ul>
      {h.refreshFailed ? (
        <p className="small field-error" role="status">
          Le rechargement a échoué : la liste ci-dessus est celle chargée précédemment.
        </p>
      ) : null}
    </div>
  );
}

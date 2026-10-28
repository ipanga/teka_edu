"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type ReactNode } from "react";
import { useFocusOnReveal } from "@/components/forms/useFocusOnReveal";
import { Button } from "@/components/ui/Button";
import { Icon } from "@/components/ui/Icon";
import { Notice } from "@/components/ui/Notice";
import type { ZodType } from "zod";
import { LEVEL_LABEL } from "@/shared/contracts/children";
import type { SessionStatus } from "@/shared/contracts/learning";
import { eventRecordedShape, sessionClosedShape, sessionResumedShape } from "@/shared/contracts/learning-responses";
import { dayFr } from "@/shared/format-fr";
import { messageFor, UNKNOWN_OUTCOME } from "@/shared/i18n/fr";
import { ACTIVITY_KIND_LABEL } from "@/shared/i18n/learning-fr";
import { familyHref } from "@/shared/links";
import { useAlive, useKeyedIntents } from "./intent";

export type RunnerActivity = { index: number; title: string; minutes: number; optional: boolean; kind: string; adultGuided: boolean };

/**
 * A recorded DONE of one slot. `catchUp` (C4-PINNED-REPLACEMENT-UI): the slot was replaced by
 * an earlier lesson's activity; its facts come from the event and its PINNED source revision
 * (title null when that revision cannot be read here), never from the current publication.
 */
export type DoneSlot = {
  date: string;
  catchUp: { plannedDate: string; level: "PS" | "GS"; activityIndex: number; title: string | null; guide: ReactNode | null } | null;
};

type Message = { tone: "sage" | "ochre"; text: string; retry?: () => void; existing?: string | null; reload?: boolean } | null;

/** eventRecordedShape, sessionResumedShape or sessionClosedShape: each answer names its session. */
type Shape = ZodType<{ sessionId: string }>;

const CLOSE_SUCCESS = "Séance terminée. Aucune observation n’a été créée automatiquement.";

/**
 * The parent's controls of ONE session (pinned lesson revision): mark a block done, skip an
 * optional block, pause, resume (on today's real date), close as completed or partial with an
 * optional declared time. Every action is decided again by the server (grant, archive, open
 * enrollment, one session per day, one DONE per slot, version on close); the page shows only
 * the server's VALIDATED answer (runtime shape, same session), re-read after each change
 * (router.refresh), never an optimistic success. An unknown outcome keeps that action's frozen
 * request (useKeyedIntents): its retry, or a second click, re-sends exactly the same one; the
 * close's declared time is locked meanwhile. Closing never creates an observation.
 */
export function SessionRunner({
  childId,
  householdId,
  sessionId,
  status,
  version,
  today,
  activities,
  guides,
  done,
  skipped,
  canRecord,
}: {
  childId: string;
  householdId: string;
  sessionId: string;
  status: SessionStatus;
  version: number;
  today: string;
  activities: RunnerActivity[];
  guides: Record<number, ReactNode>;
  done: Record<number, DoneSlot>;
  skipped: number[];
  canRecord: boolean;
}) {
  const router = useRouter();
  const alive = useAlive();
  const intents = useKeyedIntents();
  const [busy, setBusy] = useState<string | null>(null);
  const [message, setMessage] = useState<Message>(null);
  const [minutes, setMinutes] = useState("");
  const [minutesError, setMinutesError] = useState<string | null>(null);
  const msgRef = useFocusOnReveal<HTMLDivElement>(message !== null);
  const closed = status === "completed" || status === "ended_partial";
  // Completion rule (backend): every REQUIRED activity done; an optional block not done never blocks it.
  const missing = activities.filter((a) => !a.optional && !done[a.index]).length;
  const optionalLeft = activities.filter((a) => a.optional && !done[a.index]).length;
  const closeUnknown = intents.unknown("close");

  async function act(id: string, path: string, body: unknown, shape: Shape, success: string) {
    if (busy !== null) return;
    setBusy(id);
    setMessage(null);
    const r = await intents.send(id, path, body, shape);
    if (!alive.current) return;
    setBusy(null);
    // A validated success must concern THIS session; anything else is an unknown outcome.
    if (r.kind === "ok" && r.data.sessionId === sessionId) {
      setMessage({ tone: "sage", text: success });
      router.refresh();
      return;
    }
    if (r.kind === "expired") {
      window.location.assign("/connexion?etat=session-expiree");
      return;
    }
    if (r.kind === "ok" || r.kind === "uncertain") {
      // Same action, same frozen body, same key: the server answers the stored result if it committed.
      setMessage({ tone: "ochre", text: UNKNOWN_OUTCOME, retry: () => void act(id, path, body, shape, success), reload: true });
      return;
    }
    const code = r.problem.code;
    const text = code === "version_conflict" ? "La séance a changé entre-temps (autre adulte ou autre onglet). Rien n’a été écrasé : rechargez la séance avant de la terminer." : messageFor(code);
    setMessage({ tone: "ochre", text, existing: r.problem.existingSessionId ?? null, reload: true });
    router.refresh();
  }

  const event = (id: string, b: Record<string, unknown>, success: string) => act(id, `/api/v1/sessions/${sessionId}/events`, { ...b, actualDate: today }, eventRecordedShape, success);

  function close() {
    if (closeUnknown) {
      // The frozen close (its declared time included) is re-sent as it was.
      void act("close", `/api/v1/sessions/${sessionId}/complete`, null, sessionClosedShape, CLOSE_SUCCESS);
      return;
    }
    const t = minutes.trim();
    let value: number | null = null;
    if (t !== "") {
      const n = Number(t);
      if (!Number.isInteger(n) || n < 1 || n > 180) {
        setMinutesError("Indiquez un nombre entier de minutes entre 1 et 180, ou laissez vide.");
        document.getElementById("close-minutes")?.focus();
        return;
      }
      value = n;
    }
    setMinutesError(null);
    void act("close", `/api/v1/sessions/${sessionId}/complete`, { actualDate: today, selfReportedMinutes: value, expectedVersion: version }, sessionClosedShape, CLOSE_SUCCESS);
  }

  return (
    <div className="stack-lg">
      {message ? (
        <div ref={msgRef} tabIndex={-1}>
          <Notice tone={message.tone} icon={message.tone === "sage" ? "checkCircle" : "alert"} role={message.tone === "sage" ? "status" : "alert"}>
            <p>{message.text}</p>
            <div className="row">
              {message.retry ? (
                <Button variant="secondary" className="btn-sm" onClick={message.retry}>
                  Réessayer (même demande)
                </Button>
              ) : null}
              {message.existing ? (
                <Link className="btn btn-secondary btn-sm" href={familyHref(`/app/enfants/${childId}/seance/${message.existing}`, householdId)}>
                  Ouvrir la séance de ce jour
                </Link>
              ) : null}
              {message.reload ? (
                <Button variant="quiet" className="btn-sm" onClick={() => window.location.reload()}>
                  Recharger la séance
                </Button>
              ) : null}
            </div>
          </Notice>
        </div>
      ) : null}
      {status === "paused" && canRecord ? (
        <section className="paused-panel" aria-labelledby="paused-h">
          <span className="icon-wrap">
            <Icon name="clock" />
          </span>
          <h2 id="paused-h">Séance en pause</h2>
          <p>Reprenez quand l’enfant est prêt : la reprise se fait aujourd’hui ({dayFr(today)}).</p>
          <Button size="lg" loading={busy === "resume"} loadingLabel="Reprise…" onClick={() => void act("resume", `/api/v1/sessions/${sessionId}/resume`, { actualDate: today }, sessionResumedShape, "Séance reprise.")}>
            Reprendre la séance
          </Button>
        </section>
      ) : null}
      <ol className="stack-lg list-plain" aria-label="Activités de la séance">
        {activities.map((a) => {
          const d = done[a.index];
          const isSkipped = skipped.includes(a.index);
          return (
            <li key={a.index} className="card stack" id={`activite-${a.index}`}>
              <div className="card-head">
                <h2 className="activity-title">
                  {a.index}. {a.title}
                </h2>
                <span className="row">
                  <span className={`kind-pill ${a.adultGuided ? "kind-guided" : "kind-free"}`}>{ACTIVITY_KIND_LABEL[a.kind] ?? a.kind}</span>
                  <span className="tag tag-outline">{a.minutes} min</span>
                  {a.optional ? <span className="tag tag-clay">Facultatif</span> : null}
                </span>
              </div>
              {d && d.catchUp ? (
                <>
                  <p className="pill pill-muted pill-wrap">Activité prévue remplacée le {dayFr(d.date)} par un bloc de rattrapage</p>
                  <div className="catchup-box">
                    <p>
                      <strong>Activité réellement faite le {dayFr(d.date)} :</strong> activité {d.catchUp.activityIndex}
                      {d.catchUp.title ? ` « ${d.catchUp.title} »` : ""} de la leçon prévue le {dayFr(d.catchUp.plannedDate)} ({LEVEL_LABEL[d.catchUp.level]}).
                    </p>
                    <p className="small muted">
                      {d.catchUp.title
                        ? "Telle qu’elle était dans la version de cette leçon enregistrée avec le bloc (une version plus récente ne la modifie pas)."
                        : "Le contenu de cette version enregistrée n’est pas lisible ici ; seuls la date et le numéro de l’activité sont affichés."}
                    </p>
                    {d.catchUp.guide ? (
                      <details className="disclosure">
                        <summary>
                          Guide de l’activité faite
                          <Icon name="down" />
                        </summary>
                        <div className="disclosure-body">{d.catchUp.guide}</div>
                      </details>
                    ) : null}
                  </div>
                  <details className="disclosure">
                    <summary>
                      Guide de l’activité prévue (remplacée)
                      <Icon name="down" />
                    </summary>
                    <div className="disclosure-body">{guides[a.index]}</div>
                  </details>
                </>
              ) : (
                <>
                  {d ? <p className="pill pill-ok">Faite le {dayFr(d.date)}</p> : isSkipped ? <p className="pill pill-muted">Passée</p> : null}
                  {guides[a.index]}
                </>
              )}
              {canRecord && !closed && status !== "paused" && !d ? (
                <div className="row">
                  <Button loading={busy === `done-${a.index}`} loadingLabel="Enregistrement…" onClick={() => void event(`done-${a.index}`, { kind: "activity_done", activityIndex: a.index }, `Activité ${a.index} enregistrée comme faite.`)}>
                    <Icon name="checkCircle" />
                    Marquer comme faite
                  </Button>
                  {a.optional && !isSkipped ? (
                    <Button variant="secondary" loading={busy === `skip-${a.index}`} onClick={() => void event(`skip-${a.index}`, { kind: "activity_skipped", activityIndex: a.index }, `Bloc ${a.index} passé.`)}>
                      Passer ce bloc facultatif
                    </Button>
                  ) : null}
                </div>
              ) : null}
            </li>
          );
        })}
      </ol>
      {canRecord && !closed ? (
        <section className="lesson-actions" aria-label="Actions de la séance">
          <div className="la-main">
            {status !== "paused" ? (
              <Button variant="secondary" loading={busy === "pause"} onClick={() => void event("pause", { kind: "session_paused" }, "Séance mise en pause. Vous pourrez la reprendre plus tard, même un autre jour.")}>
                Mettre en pause
              </Button>
            ) : null}
          </div>
          <div className="la-more">
            <div className="field">
              <label htmlFor="close-minutes">Durée réelle (facultatif, en minutes)</label>
              <input
                id="close-minutes"
                className="input"
                inputMode="numeric"
                value={minutes}
                disabled={closeUnknown || busy === "close"}
                onChange={(e) => setMinutes(e.target.value)}
                aria-invalid={minutesError ? true : undefined}
                aria-describedby={minutesError ? "close-minutes-err close-minutes-hint" : "close-minutes-hint"}
              />
              <span id="close-minutes-hint" className="hint">
                {closeUnknown ? "Verrouillé : la clôture déjà envoyée sera renvoyée telle quelle." : "Laissez vide si vous ne savez pas : rien n’est estimé à votre place."}
              </span>
              {minutesError ? (
                <span id="close-minutes-err" className="field-error">
                  {minutesError}
                </span>
              ) : null}
            </div>
            <Button loading={busy === "close"} loadingLabel="Clôture…" disabled={busy !== null} onClick={close} aria-describedby="close-note">
              {closeUnknown ? "Renvoyer la même clôture" : "Terminer la séance"}
            </Button>
            <p id="close-note" className="small muted">
              {missing > 0
                ? `${missing} activité(s) obligatoire(s) non faite(s) : la séance sera « terminée en partie ». C’est normal.`
                : `Toutes les activités obligatoires sont faites : la séance sera « terminée ».${optionalLeft === 1 ? " Le bloc facultatif non fait n’y fait pas obstacle et n’est pas compté comme fait." : optionalLeft > 1 ? ` Les ${optionalLeft} blocs facultatifs non faits n’y font pas obstacle et ne sont pas comptés comme faits.` : ""}`}
            </p>
          </div>
        </section>
      ) : null}
    </div>
  );
}

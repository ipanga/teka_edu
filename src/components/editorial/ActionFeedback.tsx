"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, type ReactNode, type RefObject } from "react";
import { Icon } from "@/components/ui/Icon";
import { editorialMessage, FIELD_CODE_LABEL } from "@/shared/i18n/editorial-fr";
import type { ActionState } from "./action";

/**
 * The honest outcome of one editorial action (polite status, alert for refusals, focus moved to
 * the outcome). UNKNOWN outcomes keep the exact frozen request: the only actions offered are to
 * send EXACTLY that request again (same key, same body, no new identity confirmation) or to read
 * the current state from the server; the form stays locked until a definitive answer. The re-send
 * is offered within the bounded retry window only (action.ts, EDITORIAL_RETRY_WINDOW_MS).
 */
export function ActionFeedback<T>({
  id,
  state,
  frozen,
  onRetry,
  success,
  pending,
}: {
  id: string;
  state: ActionState<T>;
  frozen: boolean;
  onRetry: () => void;
  success: (data: T) => ReactNode;
  /** A plain description of the frozen request (what exactly would be sent again). */
  pending?: ReactNode;
}) {
  const router = useRouter();
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (state.kind !== "idle" && state.kind !== "sending" && state.kind !== "confirming" && state.kind !== "confirm_failed") ref.current?.focus();
  }, [state]);
  // A failed identity confirmation is shown next to the confirmation fields (StepUpBlock).
  if (state.kind === "idle" || state.kind === "confirm_failed") return null;
  if (state.kind === "confirming")
    return (
      <p className="small muted" role="status" id={id}>
        Vérification de votre identité en cours… Le formulaire est verrouillé ; rien n’est encore envoyé.
      </p>
    );
  if (state.kind === "sending")
    return (
      <p className="small muted" role="status" id={id}>
        Envoi en cours…
      </p>
    );
  if (state.kind === "interrupted")
    return (
      <div className="notice notice-ochre" role="alert" id={id} tabIndex={-1} ref={ref}>
        <Icon name="alert" />
        <div className="notice-body">
          <p>La page a été quittée pendant la vérification de votre identité : la demande n’a pas été envoyée. Confirmez de nouveau votre identité pour recommencer.</p>
        </div>
      </div>
    );
  if (state.kind === "unresolved") return <Unresolved id={id} innerRef={ref} replay={state.replay} frozen={frozen} onRetry={onRetry} pending={pending} />;
  if (state.kind === "closed") return <Closed id={id} innerRef={ref} pending={pending} />;
  if (state.kind === "ok")
    return (
      <div className="notice" role="status" id={id} tabIndex={-1} ref={ref}>
        <Icon name="checkCircle" />
        <div className="notice-body">{success(state.data)}</div>
      </div>
    );
  if (state.kind === "expired")
    return (
      <div className="notice notice-danger" role="alert" id={id} tabIndex={-1} ref={ref}>
        <Icon name="lock" />
        <div className="notice-body">
          <p>Votre session a pris fin avant que cette demande soit traitée : elle n’a pas été enregistrée. Reconnectez-vous avec la vérification en deux étapes.</p>
        </div>
      </div>
    );
  if (state.kind === "refused") {
    const errs = state.problem.errors ?? [];
    return (
      <div className="notice notice-danger" role="alert" id={id} tabIndex={-1} ref={ref}>
        <Icon name="alert" />
        <div className="notice-body">
          <p>{editorialMessage(state.problem.code)}</p>
          {errs.length > 0 ? (
            <ul className="list-dots small">
              {errs.slice(0, 20).map((e, i) => (
                <li key={`${e.field}:${e.code}:${i}`}>
                  <code className="hash">{e.field}</code> : {FIELD_CODE_LABEL[e.code] ?? e.code}
                </li>
              ))}
            </ul>
          ) : null}
        </div>
      </div>
    );
  }
  return (
    <div className="notice notice-ochre" role="alert" id={id} tabIndex={-1} ref={ref}>
      <Icon name="alert" />
      <div className="notice-body">
        <p>
          <strong>Résultat inconnu.</strong> La réponse n’est pas arrivée ou n’a pas pu être lue : la demande a peut-être été enregistrée, ou pas. Elle est gardée telle quelle et le
          formulaire reste verrouillé.
        </p>
        {pending ? <div className="small">{pending}</div> : null}
        <p className="small">
          {RETRY_WINDOW_NOTE} Aucune nouvelle confirmation d’identité n’est utilisée.
        </p>
        <div className="row">
          <button type="button" className="btn btn-primary btn-sm" onClick={onRetry} disabled={!frozen}>
            Renvoyer exactement la même demande
          </button>
          <button type="button" className="btn btn-secondary btn-sm" onClick={() => router.refresh()}>
            Afficher l’état actuel
          </button>
        </div>
      </div>
    </div>
  );
}

/**
 * Root findings D3-RETRY-PAST-IDEMPOTENCY-RETENTION and D3-REPLAY-AFTER-ACCOUNT-SWITCH: the re-send
 * is bounded in time, never unlimited, and recognised only for the account that sent it first.
 */
const RETRY_WINDOW_NOTE =
  "Pendant 12 heures après le premier envoi, et seulement avec le compte qui l’a envoyée, renvoyer exactement la même demande ne l’enregistre pas une deuxième fois : si elle a déjà été enregistrée, le serveur renvoie le même résultat sans rien refaire. Si un autre compte est connecté, le serveur la refuse sans rien enregistrer. Passé ce délai, cette page ne la renverra plus.";

/**
 * The retry window of the frozen request has closed (12 h after its first send, or a device clock
 * that cannot be trusted): nothing was sent. The request stays kept and the form locked; the human
 * reads the current state and the history, which are authoritative.
 */
function Closed({ id, innerRef, pending }: { id: string; innerRef: RefObject<HTMLDivElement | null>; pending?: ReactNode }) {
  const router = useRouter();
  return (
    <div className="notice notice-ochre" role="alert" id={id} tabIndex={-1} ref={innerRef}>
      <Icon name="alert" />
      <div className="notice-body">
        <p>
          <strong>Résultat toujours inconnu, demande non renvoyée.</strong> Plus de 12 heures se sont écoulées depuis le premier envoi (ou l’horloge de cet appareil
          n’est pas fiable) : la renvoyer maintenant pourrait l’enregistrer une deuxième fois. Rien n’a été envoyé par cette tentative.
        </p>
        {pending ? <div className="small">{pending}</div> : null}
        <p className="small">
          La première demande a peut-être été enregistrée, ou pas. Affichez l’état actuel et consultez l’historique de la révision pour le savoir. Le formulaire reste
          verrouillé sur cette page ; si la demande n’apparaît pas dans l’historique, rechargez la page pour en préparer une nouvelle.
        </p>
        <div className="row">
          <button type="button" className="btn btn-secondary btn-sm" onClick={() => router.refresh()}>
            Afficher l’état actuel
          </button>
        </div>
      </div>
    </div>
  );
}

/**
 * An EARLIER send whose answer was lost, then a refused replay (Root finding
 * D3-UNKNOWN-THEN-AUTH-REFUSAL): the refusal concerns the replay only. Never « nothing was
 * recorded »; no new request, no new identity confirmation; the exact request stays kept while
 * this page is open (same key, body and account), so it can be sent again after signing in again
 * WITH THE SAME ACCOUNT elsewhere, within the retry window of its first send. Another account
 * signed in meanwhile is refused by the server (editorial_actor_mismatch): that account is never
 * named here.
 */
function Unresolved({
  id,
  innerRef,
  replay,
  frozen,
  onRetry,
  pending,
}: {
  id: string;
  innerRef: RefObject<HTMLDivElement | null>;
  replay: { kind: "expired" } | { kind: "refused"; problem: { code: string } };
  frozen: boolean;
  onRetry: () => void;
  pending?: ReactNode;
}) {
  const router = useRouter();
  const code = replay.kind === "refused" ? replay.problem.code : null;
  const otherAccount = code === "editorial_actor_mismatch";
  const access = replay.kind === "expired" || ["unauthenticated", "session_expired", "mfa_required", "forbidden", "staff_access_disabled"].includes(code ?? "");
  const why = otherAccount
    ? " parce qu’un autre compte que celui de la première demande est maintenant connecté (par exemple dans un autre onglet) ; rien n’a été enregistré pour cet autre compte"
    : access
      ? " parce que votre accès a changé (session terminée ou droits modifiés)"
      : ` (${editorialMessage(code)})`;
  return (
    <div className="notice notice-ochre" role="alert" id={id} tabIndex={-1} ref={innerRef}>
      <Icon name="alert" />
      <div className="notice-body">
        <p>
          <strong>Résultat toujours inconnu.</strong> La réponse à votre première demande n’est pas arrivée ; la nouvelle tentative a ensuite été refusée{why}. Ce refus concerne
          seulement la nouvelle tentative : la première demande a peut-être été enregistrée, ou pas.
        </p>
        {pending ? <div className="small">{pending}</div> : null}
        <p className="small">
          {otherAccount || access
            ? "Reconnectez-vous avec le compte qui a fait la première demande, avec la vérification en deux étapes, par exemple dans un autre onglet, puis vérifiez l’état actuel. La demande reste gardée telle quelle sur cette page (même clé, même contenu, même compte) : vous pourrez la renvoyer sans nouvelle confirmation d’identité. Aucune nouvelle demande n’est créée."
            : "Affichez l’état actuel pour savoir si la première demande a été enregistrée. La demande reste gardée telle quelle et le formulaire reste verrouillé ; aucune nouvelle demande n’est créée."}{" "}
          {RETRY_WINDOW_NOTE}
        </p>
        <div className="row">
          <button type="button" className="btn btn-primary btn-sm" onClick={onRetry} disabled={!frozen}>
            Renvoyer exactement la même demande
          </button>
          <button type="button" className="btn btn-secondary btn-sm" onClick={() => router.refresh()}>
            Afficher l’état actuel
          </button>
        </div>
      </div>
    </div>
  );
}

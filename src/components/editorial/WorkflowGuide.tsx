import Link from "next/link";
import type { PackageCard } from "@/server/editorial/views";
import {
  editorialGuide,
  GATE_ORDER,
  STAGE_STATUS_LABEL,
  STAGE_TITLE,
  TONE_LABEL,
  type GateKey,
  type GateSnapshot,
  type Guide,
  type GuideInput,
  type StageKey,
  type Tone,
} from "@/shared/editorial-guide";

/** Calm status colours of the existing palette (no new visual language). */
export const TONE_PILL: Record<Tone, string> = {
  none: "pill-muted",
  pending: "pill-info",
  blocked: "pill-warn",
  accepted: "pill-ok",
  published: "pill-ok",
  withdrawn: "pill-warn",
  rejected: "pill-muted",
};

export type StageLinks = Record<StageKey, string>;

/** The guide of a package's LATEST revision, from the dashboard card (no presentation is known there). */
export function guideOfCard(card: PackageCard, roles: GuideInput["roles"]): Guide {
  const l = card.latest;
  const gates = Object.fromEntries(GATE_ORDER.map((g): [GateKey, GateSnapshot] => [g, l?.gates[g] ?? null])) as Record<GateKey, GateSnapshot>;
  return editorialGuide({
    roles,
    hasRevision: !!l,
    latest: true,
    state: l?.state ?? null,
    gates,
    openFindings: l?.openFindings ?? 0,
    openBlocking: l?.openBlocking ?? 0,
    decision: l?.decision ? { decision: l.decision, visibility: l.visibility ?? "hidden", madeVisible: l.madeVisible } : null,
    availableNow: l?.availableNow ?? 0,
    presentationCurrent: false,
  });
}

/** The stage that matters now: the first current or blocked one (else none). */
function activeStage(g: Guide): StageKey | null {
  return g.stages.find((s) => s.status === "current" || s.status === "blocked")?.key ?? null;
}

/** The six steps as a compact, keyboard-reachable list; the active one is aria-current. */
export function StageList({ guide, links, id }: { guide: Guide; links: StageLinks; id: string }) {
  const active = activeStage(guide);
  return (
    <ol className="ed-stages" aria-label="Étapes du circuit mensuel" id={id}>
      {guide.stages.map((s, n) => (
        <li key={s.key} className={`ed-stage is-${s.status}`} aria-current={s.key === active ? "step" : undefined}>
          <a href={links[s.key]}>
            <span className="ed-stage-n" aria-hidden="true">
              {n + 1}
            </span>
            <span className="ed-stage-body">
              <span className="ed-stage-title">
                <span className="sr-only">Étape {n + 1} : </span>
                {s.title}
              </span>
              <span className="ed-stage-status">{STAGE_STATUS_LABEL[s.status]}</span>
              <span className="ed-stage-sum">{s.summary}</span>
            </span>
          </a>
        </li>
      ))}
    </ol>
  );
}

/**
 * « Prochaine étape »: what THIS adult's role can do now (or who acts next), what blocks it and the
 * six steps of the month. A presentation of the recorded state only: the controls below stay the
 * ones `editorialOffers` offers, and SQL decides each action.
 */
export function WorkflowGuide({ guide, links, headingId = "next-h" }: { guide: Guide; links: StageLinks; headingId?: string }) {
  const n = guide.next;
  return (
    <section className="card stack ed-next" aria-labelledby={headingId}>
      <div className="ed-next-head">
        <h2 id={headingId}>Prochaine étape</h2>
        <span className={`pill ${TONE_PILL[guide.tone]}`}>{TONE_LABEL[guide.tone]}</span>
      </div>
      <div className="stack ed-next-body">
        <p className="ed-next-title">
          <strong>{n.title}</strong>
          {n.actor === "you" ? <span className="tag">Pour votre rôle</span> : n.actor === "other" ? <span className="tag tag-outline">Un autre rôle agit</span> : null}
        </p>
        <p className="small">{n.detail}</p>
        {guide.blockers.length > 0 ? (
          <div className="stack ed-blockers">
            <p className="small">
              <strong>Ce qui empêche « prêt pour la décision » ({guide.blockers.length}) :</strong>
            </p>
            <ul className="list-dots small">
              {guide.blockers.map((b) => (
                <li key={b.text}>
                  <a href={links[b.stage]}>{b.text}</a>
                </li>
              ))}
            </ul>
          </div>
        ) : null}
        {n.actor === "you" ? (
          <p>
            <Link className="btn btn-primary btn-sm" href={links[n.stage]}>
              Aller à l’étape « {STAGE_TITLE[n.stage]} »
            </Link>
          </p>
        ) : null}
      </div>
      <StageList guide={guide} links={links} id={`${headingId}-stages`} />
      <p className="small muted">
        Ce guide résume ce que le serveur a enregistré ; chaque action reste vérifiée par le serveur. Les contrôles automatiques ne valent jamais acceptation, et
        l’acceptation est distincte de la publication locale.
      </p>
    </section>
  );
}

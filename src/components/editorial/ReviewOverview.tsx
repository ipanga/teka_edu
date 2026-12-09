import Link from "next/link";
import type { Level, ReviewLesson, ReviewOverview as Overview, ReviewPriority } from "@/server/editorial/views";
import { CLASS_LABEL_FR } from "@/shared/class-labels";
import { dayFr } from "@/shared/format-fr";
import { EVIDENCE_LABEL } from "@/shared/i18n/learning-fr";

const LEVEL_FR: Readonly<Record<Level, string>> = { PS: CLASS_LABEL_FR.PS, GS: CLASS_LABEL_FR.GS };
const KIND_FR: Record<string, string> = { micro_block: "Micro-bloc", play: "Jeu", story: "Histoire", block: "Bloc" };
const SLOT_TAG_FR: Record<string, string> = { review: "compétence révisée", focus: "objectif travaillé", observe: "repère de la matrice" };

/** The guide's ACTUAL observation priorities (stored content), with what to watch for and where. */
function Priorities({ items }: { items: ReviewPriority[] }) {
  return (
    <>
      <dt>Priorités d’observation du guide</dt>
      <dd>
        {items.length === 0 ? (
          "aucune"
        ) : (
          <ul className="list-dots">
            {items.map((p) => (
              <li key={p.competencyId}>
                <span>{p.objectiveFr ?? p.competencyId}</span>
                {p.slotTag ? <span className="muted"> ({SLOT_TAG_FR[p.slotTag] ?? p.slotTag})</span> : null}
                {p.watchFor ? <span className="ed-words"> — à observer : {p.watchFor}</span> : null}
                {p.evidenceScope ? <span className="muted"> · {EVIDENCE_LABEL[p.evidenceScope as keyof typeof EVIDENCE_LABEL] ?? p.evidenceScope}</span> : null}
              </li>
            ))}
          </ul>
        )}
      </dd>
    </>
  );
}

function Objectives({ label, items }: { label: string; items: { competencyId: string; objectiveFr: string | null }[] }) {
  if (items.length === 0) return null;
  return (
    <>
      <dt>{label}</dt>
      <dd>
        <ul className="list-dots">
          {items.map((o) => (
            <li key={o.competencyId}>{o.objectiveFr ?? o.competencyId}</li>
          ))}
        </ul>
      </dd>
    </>
  );
}

function Guide({ revisionId, l }: { revisionId: string; l: ReviewLesson }) {
  const id = `guide-${l.level}-${l.date}`;
  return (
    <li className="card card-flat stack ed-guide" aria-labelledby={`${id}-h`}>
      <h4 id={`${id}-h`} className="row">
        <span>{dayFr(l.date)}</span>
        {l.consolidation ? <span className="tag tag-outline">Séance de consolidation</span> : null}
        {l.lastSafetyEvent === "withdrawn" ? (
          <span className="pill pill-warn">Retirée</span>
        ) : l.available ? (
          <span className="pill pill-ok">Disponible</span>
        ) : (
          <span className="pill pill-muted">Non disponible</span>
        )}
      </h4>
      <p>
        <strong className="ed-words">{l.title}</strong>
      </p>
      {l.goals.length > 0 ? (
        <ul className="list-dots small">
          {l.goals.map((g, i) => (
            <li key={i}>{g}</li>
          ))}
        </ul>
      ) : null}
      {l.childSentence ? <p className="small ed-words">« {l.childSentence} »</p> : null}
      <dl className="kv-table small">
        <dt>Déroulé</dt>
        <dd>
          {l.activities.map((a) => `${KIND_FR[a.kind] ?? a.kind} ${a.index} (${a.minutes} min${a.optional ? ", facultatif" : ""})`).join(" · ")} — environ {l.totalMinutes} min au total
        </dd>
        <Objectives label="Objectifs travaillés" items={l.focus} />
        <Objectives label="Révisions" items={l.review} />
        <Priorities items={l.priorities} />
        <Objectives label="Repères d’observation de la matrice annuelle" items={l.observe} />
        <dt>Illustrations</dt>
        <dd>{l.illustrations === 0 ? "aucune" : `${l.illustrations}`}</dd>
        <dt>Remarques</dt>
        <dd>
          {l.findings.total === 0 ? "aucune" : `${l.findings.total} (dont ${l.findings.open} ouverte(s), ${l.findings.openBlocking} bloquante(s))`}
        </dd>
      </dl>
      <p className="row">
        <Link href={`/pedagogie/revision/${revisionId}/lecon/${l.level}/${l.date}`}>Aperçu complet et version A4 du {dayFr(l.date)}</Link>
        <label className="choice small">
          {/* Memory only: an unstored, uncontrolled checkbox (no storage, no request); never a proof of review. */}
          <input type="checkbox" autoComplete="off" /> <span>Lue (aide-mémoire, non enregistrée)</span>
        </label>
      </p>
    </li>
  );
}

/**
 * Phase 3E (D8): the month's guides for the owner's review, by level (PS, then GS) and date, with a
 * readable summary each and a link to the full read-only guide (illustrations and A4 print there).
 * Native05b: each card shows the guide's ACTUAL observation priorities (also on consolidation
 * sessions, which have none of the matrix's observe tags), separately from those matrix tags.
 * The optional « Lue » boxes are a personal reading aid kept by the browser page only: nothing is
 * stored or sent, and they prove nothing about the review.
 */
export function ReviewOverview({ revisionId, overview, levels }: { revisionId: string; overview: Overview; levels: Level[] }) {
  return (
    <div className="stack">
      <p className="small muted">
        Les {levels.map((l) => `${overview[l].length} guides de ${LEVEL_FR[l].toLowerCase()}`).join(" et ")} sont présentés par date. Chaque guide s’ouvre en aperçu complet, en
        lecture seule (guide, activités, sécurité, matériel, compétences, illustrations et version imprimable A4). Les cases « Lue » sont un simple aide-mémoire de cette page :
        rien n’est enregistré et elles ne prouvent pas une relecture.
      </p>
      <div className="grid-2">
        {levels.map((lv) => (
          <section key={lv} className="stack" aria-labelledby={`ov-${lv}`}>
            <h3 id={`ov-${lv}`}>
              {LEVEL_FR[lv]} ({overview[lv].length})
            </h3>
            <ol className="stack ed-guides">
              {overview[lv].map((l) => (
                <Guide key={l.date} revisionId={revisionId} l={l} />
              ))}
            </ol>
          </section>
        ))}
      </div>
    </div>
  );
}

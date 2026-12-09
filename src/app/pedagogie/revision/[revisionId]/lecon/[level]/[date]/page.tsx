import type { Metadata } from "next";
import Link from "next/link";
import { EditorialShell, EdTitle, Hash } from "@/components/editorial/EditorialShell";
import { PrintButton } from "@/components/editorial/PrintButton";
import { FindingForm } from "@/components/editorial/ReviewForms";
import { printPageClass, ScopeNotice, ScopeTag } from "@/components/editorial/ScopeNotice";
import { FixtureBanner } from "@/components/learning/FixtureBanner";
import { ActivityGuide, DurationLine, LessonGuide, MaterialChips, shownIllustrations } from "@/components/learning/LessonGuide";
import { StaffAreaPage } from "@/components/shell/StaffAreaDenied";
import { Icon } from "@/components/ui/Icon";
import { editorialLesson, revisionHead, type Level } from "@/server/editorial/views";
import { withEditorialPage } from "@/server/pages/editorial";
import { isLearningDay } from "@/shared/contracts/learning-dates";
import { editorialOffers } from "@/shared/editorial-offers";
import { lessonContent } from "@/shared/contracts/lesson";
import { dayFr } from "@/shared/format-fr";
import { CLASS_LABEL_FR, classInTextFr } from "@/shared/class-labels";
import { monthFr, STATE_LABEL } from "@/shared/i18n/editorial-fr";
import { ACTIVITY_KIND_LABEL, EVIDENCE_LABEL } from "@/shared/i18n/learning-fr";

export const metadata: Metadata = { title: "Aperçu d’une leçon" };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const TAG_LABEL = { focus: "Travaillée", review: "Révisée", observe: "Observée" } as const;

/**
 * The COMPLETE read-only preview of one imported lesson revision (DAILY_LESSON_SPECIFICATION §3):
 * the parent guide, every activity guide (steps, dialogue, expected action) with its competency
 * traceability, success indicators, embedded revision, observation priorities, safety,
 * illustrations with their revision-bound alt text, provenance, licence and dimensions, and the
 * slot planned by the sealed projection. Printable on A4 (as many pages as the content needs),
 * every printed page stamped FICTIF for fictional content and, since Phase 3E, ESSAI SYNTHÉTIQUE
 * for rehearsal content (data-derived from the revision's stored execution scope: its own named
 * page « ed-essai », printPageClass). Nothing here is editable.
 */
export default async function LessonPreview({ params }: { params: Promise<{ revisionId: string; level: string; date: string }> }) {
  const { revisionId, level: rawLevel, date } = await params;
  const valid = UUID.test(revisionId) && (rawLevel === "PS" || rawLevel === "GS") && isLearningDay(date);
  const page = await withEditorialPage(async ({ tx }) => {
    if (!valid) return null;
    const head = await revisionHead(tx, revisionId);
    if (!head) return null;
    const lesson = await editorialLesson(tx, revisionId, rawLevel, date);
    return lesson ? { head, lesson } : null;
  });
  if (page.kind === "closed") return <StaffAreaPage area="pedagogie" />;
  if (!page.data) {
    return (
      <EditorialShell roles={page.roles} actor={page.actor.userId} scope={page.scope} crumbs={[{ href: "/pedagogie", label: "Paquets mensuels" }]}>
        <div className="page-head">
          <EdTitle>Leçon introuvable</EdTitle>
          <p className="lede">Cette révision ne contient pas de leçon pour ce niveau et cette date.</p>
        </div>
      </EditorialShell>
    );
  }
  const { head, lesson } = page.data;
  const parsed = lessonContent.safeParse(lesson.content);
  const fixture = head.contentOrigin === "fictional_fixture";
  const rehearsal = head.executionScope === "canonical_rehearsal";
  const i = head.lessons.findIndex((l) => l.level === lesson.level && l.date === lesson.date);
  const prev = i > 0 ? head.lessons[i - 1] : undefined;
  const next = i >= 0 && i < head.lessons.length - 1 ? head.lessons[i + 1] : undefined;
  const href = (l: { level: Level; date: string }) => `/pedagogie/revision/${head.packageRevisionId}/lecon/${l.level}/${l.date}`;
  const ill = shownIllustrations(lesson.illustrations, (sha) => `/api/v1/editorial/media/${sha}`);
  const c = parsed.success ? parsed.data : null;
  // Admin UX: the other level's lesson of the SAME date, and a finding recorded from here (the same
  // offer rule as the revision page; SQL re-checks the role, the latest revision and the manifest).
  const other = head.lessons.find((l) => l.date === lesson.date && l.level !== lesson.level);
  const canRecordFinding =
    !!head.executionScope &&
    editorialOffers({ roles: page.roles, latest: head.latest, state: head.state, hasOpenFinding: false, decision: null, publishedCount: 0, withdrawnCount: 0, presentationCurrent: false })
      .recordFinding;
  return (
    <EditorialShell
      roles={page.roles}
      actor={page.actor.userId}
      scope={page.scope}
      crumbs={[
        { href: "/pedagogie", label: "Paquets mensuels" },
        { href: `/pedagogie/paquet/${head.packageId}`, label: `Paquet de ${monthFr(head.month)}` },
        { href: `/pedagogie/revision/${head.packageRevisionId}#lecons`, label: `Révision n°${head.revisionNo}` },
      ]}
    >
      <div className={printPageClass(head.contentOrigin, head.executionScope)}>
      {fixture ? (
        <p className="print-stamp" aria-hidden="true">
          FICTIF · leçon de test, non approuvée · révision n°{head.revisionNo} · {lesson.level} {lesson.date}
        </p>
      ) : rehearsal ? (
        <p className="print-stamp" aria-hidden="true">
          ESSAI SYNTHÉTIQUE · répétition, décision simulée, jamais approuvée · révision n°{head.revisionNo} · {lesson.level} {lesson.date}
        </p>
      ) : null}
      <div className="page-head">
        <p className="eyebrow">
          {fixture || rehearsal ? <ScopeTag scope={head.executionScope} /> : null}
          {CLASS_LABEL_FR[lesson.level]} · {dayFr(lesson.date)} · révision n°{head.revisionNo}
          {head.state ? ` · ${STATE_LABEL[head.state]}` : ""}
          {head.latest ? "" : " · révision remplacée"}
        </p>
        <EdTitle>{c ? c.title : "Contenu illisible"}</EdTitle>
        <div className="row ed-toolbar">
          <PrintButton />
          {prev ? (
            <Link className="btn btn-quiet btn-sm" href={href(prev)}>
              <Icon name="back" />
              Leçon précédente ({prev.level} {dayFr(prev.date)})
            </Link>
          ) : null}
          {next ? (
            <Link className="btn btn-quiet btn-sm" href={href(next)}>
              Leçon suivante ({next.level} {dayFr(next.date)})
            </Link>
          ) : null}
          {other ? (
            <Link className="btn btn-secondary btn-sm" href={`${href(other)}#main`}>
              Même jour en {classInTextFr(other.level)}
            </Link>
          ) : null}
          <Link className="btn btn-quiet btn-sm" href={`/pedagogie/revision/${head.packageRevisionId}#par-date`}>
            Toutes les dates
          </Link>
        </div>
        {c && canRecordFinding && head.executionScope ? (
          <details className="disclosure ed-noprint">
            <summary>
              Signaler une remarque sur cette leçon
              <Icon name="down" />
            </summary>
            <div className="disclosure-body">
              <FindingForm
                revisionId={head.packageRevisionId}
                manifestSha256={head.manifestSha256}
                scope={head.executionScope}
                lessons={[{ level: lesson.level, date: lesson.date, label: `${lesson.level} · ${dayFr(lesson.date)}`, activities: c.activities.length }]}
                initialLesson={`${lesson.level}:${lesson.date}`}
              />
            </div>
          </details>
        ) : null}
        <dl className="kv-table ed-facts">
          <dt>Leçon</dt>
          <dd>
            <code className="hash">{c?.lessonId ?? "—"}</code>
          </dd>
          <dt>Contenu (SHA-256)</dt>
          <dd>
            <Hash value={lesson.contentSha256} />
          </dd>
          <dt>Manifeste de la révision</dt>
          <dd>
            <Hash value={head.manifestSha256} />
          </dd>
        </dl>
      </div>
      {!c ? (
        <div className="error-state" role="alert">
          <h2>Le contenu de cette leçon ne respecte pas le contrat attendu</h2>
          <p>Il est conservé tel quel par le serveur ; signalez-le par une remarque sur la révision.</p>
        </div>
      ) : (
        <div className="stack-lg ed-lesson">
          <FixtureBanner origin={head.contentOrigin} notice={c.fixtureNotice ?? null} title={c.title} />
          <ScopeNotice scope={head.executionScope} />
          <section className="card stack" aria-labelledby="ov-h">
            <h2 id="ov-h">En bref</h2>
            <DurationLine lesson={c} />
            <MaterialChips lesson={c} />
          </section>
          <LessonGuide lesson={c} illustrations={ill} />

          <section className="stack-lg" aria-labelledby="acts-h">
            <h2 id="acts-h">Les {c.activities.length} activités, guide complet</h2>
            {c.activities.map((a) => {
              const trace = lesson.traceability.filter((t) => t.activityIndex === a.index);
              return (
                <article key={a.index} className="card stack ed-activity" aria-labelledby={`act-${a.index}-h`}>
                  <h3 id={`act-${a.index}-h`}>
                    Activité {a.index} · {a.title}
                  </h3>
                  <p className="small muted">
                    {ACTIVITY_KIND_LABEL[a.kind] ?? a.kind} · {a.minutes} min · {a.adultGuided ? "guidée par l’adulte" : "en autonomie"}
                    {a.optional ? " · facultative" : ""}
                  </p>
                  <ActivityGuide activity={a} illustrations={ill} />
                  <div className="stack">
                    <h4>Compétences servies</h4>
                    <ul className="list-dots small">
                      {trace.map((t) => (
                        <li key={`${t.tagKind}:${t.competencyId}`}>
                          <strong>{TAG_LABEL[t.tagKind]}</strong> · <code className="hash">{t.competencyId}</code> — {t.objectiveFr ?? "objectif introuvable dans le programme"}
                        </li>
                      ))}
                    </ul>
                  </div>
                </article>
              );
            })}
          </section>

          <section className="card stack" aria-labelledby="follow-h">
            <h2 id="follow-h">Réussite, révision et observation</h2>
            <h3>Indicateurs de réussite</h3>
            <ul className="list-dots">
              {c.successIndicators.map((s) => (
                <li key={s.competencyId}>
                  <code className="hash">{s.competencyId}</code> : {s.indicators.join(" ; ")}
                </li>
              ))}
              {c.successIndicators.length === 0 ? <li>Aucune compétence travaillée ce jour-là (révision seulement).</li> : null}
            </ul>
            <h3>Révision intégrée</h3>
            <ul className="list-dots">
              {c.embeddedRevision.map((r) => (
                <li key={r.competencyId}>
                  <code className="hash">{r.competencyId}</code> · {r.minutes} min : {r.how}
                </li>
              ))}
              {c.embeddedRevision.length === 0 ? <li>Aucune révision prévue.</li> : null}
            </ul>
            <h3>Observation prioritaire</h3>
            <ul className="list-dots">
              {c.observation.map((o) => (
                <li key={o.competencyId}>
                  <code className="hash">{o.competencyId}</code> : {o.watchFor} ({EVIDENCE_LABEL[o.evidenceScope]})
                </li>
              ))}
            </ul>
            <h3>Pratique</h3>
            <p>{c.practice}</p>
          </section>

          <section className="card stack" aria-labelledby="trace-h">
            <h2 id="trace-h">Traçabilité avec le créneau prévu</h2>
            <p className="small muted">
              Créneau du programme annuel scellé : {lesson.slot.annualStage ?? "—"}. {lesson.slot.planningNote ?? ""}
            </p>
            <ul className="list-dots small">
              {lesson.slot.tags.map((t) => (
                <li key={`${t.kind}:${t.competencyId}`}>
                  <strong>{TAG_LABEL[t.kind]}</strong>
                  {t.readinessCheck ? " (vérification de prérequis)" : ""} · <code className="hash">{t.competencyId}</code> — {t.objectiveFr ?? "—"}
                </li>
              ))}
            </ul>
          </section>

          {lesson.illustrations.length > 0 ? (
            <section className="card stack" aria-labelledby="lill-h">
              <h2 id="lill-h">Illustrations de cette leçon : provenance</h2>
              <ul className="list-plain small">
                {lesson.illustrations.map((x) => (
                  <li key={`${x.descriptorSha256}:${x.activityIndex ?? 0}`}>
                    {x.activityIndex === null ? "Leçon entière" : `Activité ${x.activityIndex}`} · {x.width} × {x.height} px · {x.mediaType} ·{" "}
                    {x.provenanceKind === "codex_generated" ? "création originale de Codex" : "sous licence"} : <span className="ed-words">{x.provenanceReference}</span>
                    {x.licence ? ` · licence : ${x.licence}` : ""}
                    <br />
                    Texte alternatif : <span className="ed-words">{x.altFr}</span>
                  </li>
                ))}
              </ul>
            </section>
          ) : null}
        </div>
      )}
      </div>
    </EditorialShell>
  );
}

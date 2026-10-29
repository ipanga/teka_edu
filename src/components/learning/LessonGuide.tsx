import { Icon } from "@/components/ui/Icon";
import type { LessonContent } from "@/shared/contracts/lesson";
import { ACTIVITY_KIND_LABEL, SEGMENT_KIND_LABEL } from "@/shared/i18n/learning-fr";
import type { ShownIllustration } from "@/shared/illustrations";
import { LessonFigures } from "./LessonFigures";

export { shownIllustrations, type ShownIllustration } from "@/shared/illustrations";

/** Minutes of a lesson: nominal total, adult-guided part (rituals, micro-blocks, story), recordable blocks. */
export function lessonBudget(l: LessonContent): { total: number; guided: number; free: number; rest: number; optional: number } {
  const seg = l.segments.reduce((s, x) => s + x.minutes, 0);
  const act = l.activities.reduce((s, a) => s + a.minutes, 0);
  const guided = l.segments.filter((s) => s.adultGuided).reduce((s, x) => s + x.minutes, 0) + l.activities.filter((a) => a.adultGuided).reduce((s, a) => s + a.minutes, 0);
  const rest = l.segments.filter((s) => s.kind === "rest" || s.kind === "transition").reduce((s, x) => s + x.minutes, 0);
  const optional = l.activities.filter((a) => a.optional).reduce((s, a) => s + a.minutes, 0);
  return { total: seg + act, guided, rest, free: seg + act - guided - rest, optional };
}

/** Duration line: the nominal ~45 min is a flexible hands-on time, not 45 min of screen. */
export function DurationLine({ lesson }: { lesson: LessonContent }) {
  const b = lessonBudget(lesson);
  return (
    <p className="hero-dur">
      <Icon name="clock" />
      <span>
        <strong>Environ {b.total} min au total</strong>, souple et surtout avec les mains : {b.guided} min guidées par l’adulte
        {lesson.level === "PS" ? " (rituels et histoire compris)" : ""}, le reste en jeu, mouvement et pauses. L’écran sert seulement à l’adulte.
        {b.optional > 0 ? ` Le bloc 4 facultatif (${b.optional} min) remplace du temps : il ne s’ajoute pas.` : ""}
      </span>
    </p>
  );
}

export function MaterialChips({ lesson }: { lesson: LessonContent }) {
  return (
    <div className="hero-mats">
      <p className="hero-mats-h">
        <Icon name="hand" />
        Matériel ({lesson.materials.length}) — aucune imprimante nécessaire
      </p>
      <ul className="mat-chips">
        {lesson.materials.map((m) => (
          <li key={m.item}>
            {m.item} · {m.qty}
          </li>
        ))}
      </ul>
    </div>
  );
}

/**
 * The complete parent guide of ONE immutable lesson revision (DAILY_LESSON_SPECIFICATION §3):
 * goals, the child's sentence, materials with safety, preparation, readiness variants, the
 * timeline (segments and the 3-4 recordable blocks), safety, printer-free variant, screen use,
 * fatigue and stop, optional English parent help (flagged), difficulty variants, limits.
 * Rendered from the published (or session-pinned) revision as stored; nothing is invented.
 */
export function LessonGuide({ lesson, illustrations = [] }: { lesson: LessonContent; illustrations?: ShownIllustration[] }) {
  const b = lessonBudget(lesson);
  // EVERY lesson-level illustration (not tied to an activity), in the lesson's own order.
  const scenes = illustrations.filter((i) => i.activityIndex === null);
  // Geometry as SVG attributes (the CSP forbids inline style attributes).
  const w = (n: number) => Math.max(0, (n / Math.max(b.total, 1)) * 100);
  const sizes = [
    { cls: "b-guided", n: b.guided },
    { cls: "b-free", n: b.free },
    { cls: "b-rest", n: b.rest },
  ];
  const parts = sizes.map((p, i) => ({ ...p, x: sizes.slice(0, i).reduce((s, q) => s + w(q.n), 0) }));
  return (
    <div className="lesson-cols">
      <div className="stack-lg">
        <section className="card stack" aria-labelledby="goals-h">
          <h2 id="goals-h">Objectifs</h2>
          <ol className="goal-list">
            {lesson.goals.map((g) => (
              <li key={g.fr}>
                <span>{g.fr}</span>
              </li>
            ))}
          </ol>
          <p className="child-quote" lang="fr">
            « {lesson.childSentence} »
          </p>
          <p className="small muted">Phrase que l’enfant peut dire à la fin. Vérification de départ : {lesson.entryCheck}</p>
        </section>
        <section className="card stack" aria-labelledby="plan-h">
          <h2 id="plan-h">Déroulé</h2>
          <div className="budget">
            <svg className="budget-svg" viewBox="0 0 100 12" preserveAspectRatio="none" aria-hidden="true" focusable="false">
              {parts.map((p) => (
                <rect key={p.cls} className={p.cls} x={p.x} y={0} width={w(p.n)} height={12} />
              ))}
            </svg>
            <ul className="budget-legend">
              <li>
                <i className="sw-guided" />
                Guidé par l’adulte : {b.guided} min
              </li>
              <li>
                <i className="sw-free" />
                Jeu et mouvement : {b.free} min
              </li>
              <li>
                <i className="sw-rest" />
                Repos et transitions : {b.rest} min
              </li>
            </ul>
          </div>
          <h3>Les {lesson.activities.length} activités à enregistrer</h3>
          <ul className="plan-list">
            {lesson.activities.map((a) => (
              <li key={a.index}>
                <span className="min">{a.minutes} min</span>
                <span className="is-activity">
                  {a.index}. {a.title}
                  {a.optional ? " (facultatif)" : ""}
                </span>
                <span className={`kind-pill ${a.adultGuided ? "kind-guided" : "kind-free"}`}>{ACTIVITY_KIND_LABEL[a.kind] ?? a.kind}</span>
              </li>
            ))}
          </ul>
          <h3>Autour des activités</h3>
          <ul className="plan-list">
            {lesson.segments.map((s) => (
              <li key={s.name}>
                <span className="min">{s.minutes} min</span>
                <span>{s.name}</span>
                <span className={`kind-pill ${s.adultGuided ? "kind-guided" : s.kind === "rest" || s.kind === "transition" ? "kind-rest" : "kind-free"}`}>{SEGMENT_KIND_LABEL[s.kind] ?? s.kind}</span>
              </li>
            ))}
          </ul>
          {lesson.level === "PS" ? (
            <p className="small muted">Petite section : le temps guidé reste court (10 à 15 min au total), à l’intérieur des 45 min ; rituels et histoire en font partie.</p>
          ) : (
            <p className="small muted">Grande section : 3 blocs, et un bloc 4 facultatif qui remplace du temps.</p>
          )}
        </section>
        {lesson.competencyLinks.readinessChecks.length > 0 ? (
          <section className="card stack" aria-labelledby="ready-h">
            <h2 id="ready-h">Si l’enfant n’a pas encore vu…</h2>
            <ul className="list-dots">
              {lesson.competencyLinks.readinessChecks.map((r) => (
                <li key={r.competencyId}>{r.ifNotYetSeen}</li>
              ))}
            </ul>
          </section>
        ) : null}
        <section className="card stack" aria-labelledby="var-h">
          <h2 id="var-h">Adapter</h2>
          <dl className="kv-table">
            <dt>Plus facile</dt>
            <dd>{lesson.difficultyVariants.easier}</dd>
            <dt>Plus difficile</dt>
            <dd>{lesson.difficultyVariants.harder}</dd>
            <dt>Sans imprimante</dt>
            <dd>{lesson.printerFreeVariant}</dd>
            <dt>Fatigue, arrêt</dt>
            <dd>{lesson.fatigueAndStop}</dd>
          </dl>
        </section>
      </div>
      <div className="stack-lg">
        <LessonFigures list={scenes} label="Illustrations de la leçon" />
        <section className="card stack" aria-labelledby="mat-h">
          <h2 id="mat-h">Matériel</h2>
          <ul className="materials">
            {lesson.materials.map((m) => (
              <li key={m.item}>
                <strong>
                  {m.item} · {m.qty}
                </strong>
                <span className="note">Sécurité : {m.safety}</span>
              </li>
            ))}
          </ul>
          <p className="small">
            Préparation ({lesson.preparation.minutes} min) : {lesson.preparation.steps.join(" ")}
          </p>
        </section>
        <section className="card card-ochre stack" aria-labelledby="safe-h">
          <h2 id="safe-h">Sécurité</h2>
          <ul className="list-dots">
            {lesson.safety.map((s) => (
              <li key={s}>{s}</li>
            ))}
          </ul>
        </section>
        <section className="card card-sage stack" aria-labelledby="screen-h">
          <h2 id="screen-h">Écran à l’écart</h2>
          <p>{lesson.screenAway}</p>
          <p className="small muted">{lesson.screenUse}</p>
        </section>
        {lesson.englishParentBridge || lesson.goals.some((g) => g.enParentNote) ? (
          <details className="disclosure en-help">
            <summary>
              <span className="en-flag" lang="en">
                EN
              </span>
              Aide en anglais pour l’adulte (facultative)
              <Icon name="down" />
            </summary>
            <div className="disclosure-body stack" lang="en">
              {lesson.englishParentBridge ? <p>{lesson.englishParentBridge.text}</p> : null}
              <ul className="list-dots">
                {lesson.goals
                  .filter((g) => g.enParentNote)
                  .map((g) => (
                    <li key={g.fr}>{g.enParentNote}</li>
                  ))}
              </ul>
            </div>
          </details>
        ) : null}
        <p className="small muted">{lesson.limitations}</p>
      </div>
    </div>
  );
}

/** One recordable block: steps, the parent dialogue and what to expect from the child (and ALL its own illustrations, if any). */
export function ActivityGuide({ activity, illustrations = [] }: { activity: LessonContent["activities"][number]; illustrations?: readonly ShownIllustration[] }) {
  const own = illustrations.filter((i) => i.activityIndex === activity.index);
  return (
    <div className="stack">
      <ol className="steps">
        {activity.steps.map((s) => (
          <li key={s}>{s}</li>
        ))}
      </ol>
      <LessonFigures list={own} label={`Illustrations de l’activité ${activity.index}`} />
      <div className="dialogue">
        {activity.dialogue.map((d) => (
          <div className="say" key={d.parentFr}>
            <p className="say-line">
              <span className="say-who">Vous dites</span>
              <span className="say-parent" lang="fr">
                {d.parentFr}
              </span>
            </p>
            <p className="say-line">
              <span className="say-who">L’enfant</span>
              <span className="say-child">{d.expectedChild}</span>
            </p>
            <p className="say-line">
              <span className="say-who">Vous reprenez</span>
              <span>{d.recastFr}</span>
            </p>
          </div>
        ))}
      </div>
      <p className="small muted">Ce que fait l’enfant : {activity.expectedChildAction}</p>
    </div>
  );
}

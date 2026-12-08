import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { AppShell } from "@/components/shell/AppShell";
import { Icon } from "@/components/ui/Icon";
import { Notice } from "@/components/ui/Notice";
import { SiblingSwitch } from "@/components/v2/family/SiblingSwitch";
import { GRADE_LABEL_FR, pilotDayFr } from "@/components/v2/pilot-family/copy";
import { LIBRARY_DOMAINS } from "@/components/v2/pilot-library/domains";
import { canUseV2 } from "@/server/v2/feature";
import { familyHref } from "@/shared/links";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Progression" };

const MONTH_FR = new Intl.DateTimeFormat("fr-FR", { month: "long", year: "numeric", timeZone: "UTC" });
const STATUS_FR = { new: "pas encore commencé", "in-progress": "en cours", completed: "terminé" } as const;

function plural(n: number, one: string, many: string): string {
  return `${n} ${n > 1 ? many : one}`;
}

/**
 * TEKA-V2-P07B « Progression » of a V2 family, read from the V2 activity records only (pilotProgressView). It shows
 * what the child DID (games offered, opened, finished, activities finished, games replayed, by domain and month) and
 * says plainly what it does NOT measure: an activity finished in a game is not an independently demonstrated skill.
 * No score, no ranking, no comparison between children.
 */
export default async function V2ProgressPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  if (!canUseV2()) notFound();
  const sp = await searchParams;
  const [{ loadV2ChildPage }, { pilotProgressView }] = await Promise.all([import("@/server/pages/v2-family"), import("@/server/v2/pilot/library")]);
  const ctx = await loadV2ChildPage(sp, (a, tx, id) => pilotProgressView(tx, a, id));
  if (ctx.mode !== "v2") notFound();
  const hid = ctx.household.id;
  const { siblings, selected, data } = ctx.data;
  const lessons = data?.lessons ?? [];
  const done = lessons.filter((l) => l.status === "completed");
  const going = lessons.filter((l) => l.status === "in-progress");
  const activities = lessons.reduce((n, l) => n + l.activitiesDone, 0);
  const replayed = lessons.filter((l) => l.runs > 1).length;
  const domains = LIBRARY_DOMAINS.map((d) => {
    const of = lessons.filter((l) => l.domain === d.code);
    return { ...d, offered: of.length, done: of.filter((l) => l.status === "completed").length };
  }).filter((d) => d.offered > 0);
  const months = [...new Set(lessons.map((l) => l.date.slice(0, 7)))].reverse();

  return (
    <AppShell current="progression" email={ctx.actor.email} household={ctx.household} households={ctx.households}>
      <div className="page-head">
        <h1>Progression</h1>
        <p className="lede">
          Ce que {selected?.name ?? "l’enfant"} a fait dans ses jeux, jusqu’au {data ? pilotDayFr(data.today) : "jour affiché"}. Chaque enfant a son propre
          suivi : Teka ne compare jamais les enfants.
        </p>
      </div>
      <div className="stack-lg">
        <SiblingSwitch siblings={siblings} selectedId={selected?.id ?? null} path="/app/pilote/progression" householdId={hid} />
        {!selected ? (
          <section className="empty">
            <h2>Aucun enfant pour l’instant</h2>
            <Link className="btn btn-primary" href={familyHref("/app/enfants/ajouter", hid)}>
              <Icon name="plus" /> Ajouter un enfant
            </Link>
          </section>
        ) : !data || !data.enabled || lessons.length === 0 ? (
          <section className="empty">
            <h2>{selected.grade ? `Pas encore de jeu pour ${selected.name}` : `La classe de ${selected.name} n’est pas encore choisie`}</h2>
            <p>{selected.grade ? "Le suivi apparaît après le premier jour de jeu." : "Le suivi apparaît dès que la classe est confirmée."}</p>
            <Link className="btn btn-primary" href={familyHref(`/app/pilote/${selected.id}`, hid)}>
              <Icon name="play" /> {selected.grade ? "Aller jouer" : "Choisir la classe"}
            </Link>
          </section>
        ) : (
          <>
            <section aria-labelledby="p-done">
              <h2 id="p-done">
                Ce que {selected.name} a fait{selected.grade ? ` · ${GRADE_LABEL_FR[selected.grade]}` : ""}
              </h2>
              <ul className="v2-tiles" role="list">
                <li className="card v2-tile">
                  <strong>{done.length}</strong>
                  <span>
                    {done.length > 1 ? "jeux terminés" : "jeu terminé"} sur {plural(data.offered.school, "jour d’école proposé", "jours d’école proposés")}
                    {data.offered.vacation > 0 ? ` (et ${plural(data.offered.vacation, "jour de vacances facultatif", "jours de vacances facultatifs")})` : ""}
                  </span>
                </li>
                <li className="card v2-tile">
                  <strong>{going.length}</strong>
                  <span>{going.length > 1 ? "jeux commencés, pas finis" : "jeu commencé, pas fini"} : ils reprennent où ils se sont arrêtés</span>
                </li>
                <li className="card v2-tile">
                  <strong>{activities}</strong>
                  <span>{activities > 1 ? "activités terminées" : "activité terminée"} (chaque jeu en a plusieurs)</span>
                </li>
                <li className="card v2-tile">
                  <strong>{replayed}</strong>
                  <span>{replayed > 1 ? "jeux rejoués" : "jeu rejoué"} : refaire un jeu est encouragé, ce n’est pas un échec</span>
                </li>
              </ul>
            </section>

            <section className="card" aria-labelledby="p-dom">
              <h2 id="p-dom">Par domaine</h2>
              <p className="muted">Jeux terminés parmi ceux proposés jusqu’à aujourd’hui.</p>
              <ul className="v2-domains" role="list">
                {domains.map((d) => (
                  <li key={d.code}>
                    <span className="v2-domains__label">{d.labelFr}</span>
                    <span className="v2-domains__bar" aria-hidden="true">
                      <span style={{ width: `${Math.round((100 * d.done) / Math.max(1, d.offered))}%` }} />
                    </span>
                    <span className="v2-domains__n">
                      {d.done} sur {d.offered}
                    </span>
                  </li>
                ))}
              </ul>
            </section>

            <Notice tone="ochre" icon="info" role="note">
              <p>
                <strong>Ce que ces chiffres ne disent pas.</strong> Terminer un jeu montre que {selected.name} a fait les activités, avec l’aide d’Oka et
                souvent la vôtre. Ce n’est pas une preuve qu’une compétence est acquise : Teka ne note pas et n’évalue pas la maîtrise. Ce que vous
                observez vous-même (à la maison, à l’école) reste le meilleur repère.
              </p>
            </Notice>

            <section className="card" aria-labelledby="p-hist">
              <h2 id="p-hist">Jeu par jeu</h2>
              {months.map((m) => (
                <details key={m} className="v2-month" open={m === months[0]}>
                  <summary>{MONTH_FR.format(new Date(`${m}-01T00:00:00Z`))}</summary>
                  <ul className="v2-cal__list" role="list">
                    {lessons
                      .filter((l) => l.date.startsWith(m))
                      .reverse()
                      .map((l) => (
                        <li key={l.lessonVersionId}>
                          <span className="v2-cal__date">{pilotDayFr(l.date)}</span>
                          <span className="v2-cal__title">{l.titleFr}</span>
                          <span className={`v2-status is-${l.status}`}>{STATUS_FR[l.status]}</span>
                          {l.status !== "new" ? (
                            <span className="v2-status">
                              {l.activitiesDone} / {l.activityCount} activités{l.runs > 1 ? ` · joué ${l.runs} fois` : ""}
                            </span>
                          ) : null}
                        </li>
                      ))}
                  </ul>
                </details>
              ))}
            </section>
          </>
        )}
      </div>
    </AppShell>
  );
}

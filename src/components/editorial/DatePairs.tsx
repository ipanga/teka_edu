import type { Level, ReviewLesson, ReviewOverview } from "@/server/editorial/views";
import { CLASS_LABEL_FR } from "@/shared/class-labels";
import { dayFr } from "@/shared/format-fr";

const LEVEL_FR: Readonly<Record<Level, string>> = { PS: CLASS_LABEL_FR.PS, GS: CLASS_LABEL_FR.GS };

/** Every date of the month, with that date's lesson for each level (or none), in date order. */
export function pairByDate(overview: ReviewOverview, levels: Level[]): { date: string; cells: { level: Level; lesson: ReviewLesson | null }[] }[] {
  const dates = [...new Set(levels.flatMap((lv) => overview[lv].map((l) => l.date)))].sort();
  return dates.map((date) => ({ date, cells: levels.map((level) => ({ level, lesson: overview[level].find((l) => l.date === date) ?? null })) }));
}

/**
 * Admin UX: direct navigation by date and level, PS and GS side by side for each eligible date.
 * Each link opens the complete read-only preview at its main content (`#main`). The per-level
 * summaries below (« Guides du mois ») stay unchanged; this is only a faster way in.
 */
export function DatePairs({ revisionId, overview, levels }: { revisionId: string; overview: ReviewOverview; levels: Level[] }) {
  const rows = pairByDate(overview, levels);
  if (rows.length === 0) return <p className="small">Aucune leçon dans cette révision.</p>;
  return (
    <ol className="ed-pairs">
      {rows.map((r) => (
        <li key={r.date} className="ed-pair">
          <p className="ed-pair-date">{dayFr(r.date)}</p>
          <div className="ed-pair-cells">
            {r.cells.map(({ level, lesson: l }) =>
              l ? (
                <a key={level} className="ed-pair-cell" href={`/pedagogie/revision/${revisionId}/lecon/${level}/${r.date}#main`}>
                  <span className="ed-pair-meta">
                    <span className="tag" aria-hidden="true">
                      {level}
                    </span>
                    <span className="sr-only">
                      {LEVEL_FR[level]}, {dayFr(r.date)} :{" "}
                    </span>
                    {l.consolidation ? <span className="tag tag-outline">Consolidation</span> : null}
                    {l.findings.openBlocking > 0 ? (
                      <span className="pill pill-warn">{l.findings.openBlocking} bloquante(s)</span>
                    ) : l.findings.open > 0 ? (
                      <span className="pill pill-muted">{l.findings.open} remarque(s)</span>
                    ) : null}
                    {l.lastSafetyEvent === "withdrawn" ? <span className="pill pill-warn">Retirée</span> : null}
                  </span>
                  <span className="ed-pair-title">{l.title}</span>
                </a>
              ) : (
                <span key={level} className="ed-pair-cell is-empty">
                  <span className="tag tag-outline">{level}</span> <span className="small muted">Pas de leçon ce jour</span>
                </span>
              ),
            )}
          </div>
        </li>
      ))}
    </ol>
  );
}

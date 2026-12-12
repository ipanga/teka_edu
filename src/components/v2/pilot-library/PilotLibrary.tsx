"use client";

/**
 * « Bibliothèque » of one child, in the Phase 01 prototype composition (child bar with « Accueil »,
 * library head with Oka, one shelf of activity cards per domain; styles: pilot-phase01/phase01.css).
 * Playing from here is a revision: an in-memory run (./revision). Nothing is sent or stored.
 */
import Link from "next/link";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { createPilotAudioController } from "@/components/v2/pilot/audio";
import { CoverFrame } from "@/components/v2/pilot/PilotIntro";
import { PilotPlayer } from "@/components/v2/pilot/PilotPlayer";
import { assessmentFr, libraryCardDateNameFr, libraryDateFr } from "@/components/v2/pilot-family/copy";
import { OriginalIcon } from "@/components/v2/pilot-family/original";
import "@/components/v2/pilot-phase01/phase01.css";
import "@/components/v2/pilot-family/pilot-immersive.css";
import { LIBRARY_DOMAINS } from "./domains";
import { DONE_EARLIER_FR } from "./earlier";
import { createRevisionRun } from "./revision";
import type { LibraryEntry, LibraryStatus, LibraryView } from "./types";

const STATUS_FR: Record<LibraryStatus, string> = { new: "Nouveau", "in-progress": "À reprendre", completed: "Fini" };

type Playing = { entry: LibraryEntry; n: number; run: ReturnType<typeof createRevisionRun> };

const MONTH_FR = new Intl.DateTimeFormat("fr-FR", { month: "long", timeZone: "UTC" });
function monthName(m: string): string {
  const s = MONTH_FR.format(new Date(`${m}-01T00:00:00Z`));
  return s.charAt(0).toUpperCase() + s.slice(1);
}

export interface PilotLibraryProps {
  view: LibraryView;
  /** TEKA-V2-P07B: month shown first (YYYY-MM, e.g. from the calendar); default: the latest month listed. */
  initialMonth?: string | null;
  /**
   * TEKA-V2-P10B: a lesson to revise (the empty-day suggestion of the child home): its card is shown and focused. Only a
   * listed entry is honoured; nothing starts by itself and nothing is recorded.
   */
  initialLesson?: string | null;
  homeHref: string;
  switchHref: string;
  mascotSrc?: string;
}

export function PilotLibrary({ view, homeHref, switchHref, mascotSrc, initialMonth = null, initialLesson = null }: PilotLibraryProps) {
  const [playing, setPlaying] = useState<Playing | null>(null);
  // TEKA-V2-P07B (UX-4 / M3): one month at a time instead of the whole year on one very long page.
  const months = [...new Set(view.entries.map((e) => e.date?.slice(0, 7)).filter((m): m is string => !!m))].sort();
  const suggested = initialLesson === null ? null : (view.entries.find((e) => e.lessonVersionId === initialLesson) ?? null);
  const suggestedMonth = suggested?.date?.slice(0, 7) ?? null;
  const [month, setMonth] = useState<string | null>(
    suggestedMonth && months.includes(suggestedMonth) ? suggestedMonth : initialMonth && months.includes(initialMonth) ? initialMonth : (months.at(-1) ?? null),
  );
  const [muted, setMuted] = useState(false);
  const [audio] = useState(() => createPilotAudioController());
  const heard = useSyncExternalStore(audio.subscribe, audio.getState, audio.getState);
  const count = useRef(0);
  const returnTo = useRef<string | null>(null);
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => () => audio.stop(), [audio]);

  // TEKA-V2-P10B: the suggested revision's card is brought into view and focused once (no game starts by itself).
  const suggestedId = suggested?.lessonVersionId ?? null;
  useEffect(() => {
    if (suggestedId === null) return;
    const card = rootRef.current?.querySelector<HTMLElement>(`[data-activity="${CSS.escape(suggestedId)}"]`);
    card?.scrollIntoView({ block: "center" });
    card?.focus();
  }, [suggestedId]);

  // Back from a game: focus returns to the card it was opened from.
  useEffect(() => {
    if (playing || returnTo.current === null) return;
    rootRef.current?.querySelector<HTMLElement>(`[data-activity="${returnTo.current}"]`)?.focus();
    returnTo.current = null;
  }, [playing]);

  const start = (entry: LibraryEntry) => {
    if (!entry.play) return;
    audio.stop();
    count.current += 1;
    returnTo.current = null;
    setPlaying({ entry, n: count.current, run: createRevisionRun(entry.play.lesson, `revision-${count.current}`) });
  };

  const leave = () => {
    returnTo.current = playing?.entry.lessonVersionId ?? null;
    setPlaying(null);
  };

  if (playing?.entry.play) {
    const { entry, run, n } = playing;
    const { lesson, media } = playing.entry.play;
    return (
      <div data-pilot-immersive="">
        <PilotPlayer
          key={n}
          lesson={lesson}
          snapshot={run.snapshot}
          media={media}
          onTransition={run.onTransition}
          mascotSrc={mascotSrc}
          onExit={leave}
          completionActions={
            <>
              <button type="button" className="btn btn--primary" onClick={leave}>
                Retour à la bibliothèque
              </button>
              <button type="button" className="btn btn--soft" onClick={() => start(entry)}>
                <OriginalIcon name="restart" />
                Recommencer
              </button>
            </>
          }
        />
      </div>
    );
  }

  const listen = (entry: LibraryEntry) => {
    if (!entry.intro) return;
    audio.stop();
    void audio.play(entry.lessonVersionId, entry.intro.src);
  };
  const heardEntry = view.entries.find((e) => e.lessonVersionId === heard.clipId) ?? null;
  const silentText = heardEntry?.intro && (heard.status === "error" || heard.status === "blocked") ? heardEntry.intro.transcriptFr : null;
  const shown = month === null ? view.entries : view.entries.filter((e) => e.date?.startsWith(month));
  const shelves = LIBRARY_DOMAINS.map((d) => ({ ...d, entries: shown.filter((e) => e.domain === d.code) })).filter((s) => s.entries.length > 0);

  return (
    <div className="teka-phase01" ref={rootRef} data-pilot-immersive="">
      <div className={`screen screen--library ${view.gradeCode === "GS" ? "grade-gs" : "grade-ps"}`}>
        <header className="child-bar">
          <Link className="btn btn--soft" href={homeHref}>
            <OriginalIcon name="back" />
            <span>Accueil</span>
          </Link>
          <div className="bar-actions">
            <button
              type="button"
              className="ctl ctl--mute"
              aria-pressed={muted}
              aria-label={muted ? "Son coupé" : "Son : couper"}
              onClick={() => {
                if (!muted) audio.stop();
                setMuted(!muted);
              }}
            >
              <OriginalIcon name={muted ? "mute" : "sound"} className="icon icon--lg" />
              <span className="ctl__label">{muted ? "Son coupé" : "Son"}</span>
            </button>
            <Link className="btn btn--parent" href={switchHref} aria-label="Changer d’enfant">
              <OriginalIcon name="people" />
              <span>Changer d’enfant</span>
            </Link>
          </div>
        </header>
        <div className="library-head">
          <h1>Bibliothèque</h1>
          {mascotSrc ? (
            <div className="mascot mascot--sm" data-pose="neutral" aria-hidden="true">
              <div className="mascot__figure">
                <img className="mascot__base" src={mascotSrc} alt="" draggable={false} />
              </div>
            </div>
          ) : null}
          <p>Ici on rejoue pour s’entraîner : rien n’est enregistré.</p>
        </div>
        {months.length > 1 ? (
          <nav className="month-pick" aria-label="Choisir le mois">
            {months.map((m) => (
              <button key={m} type="button" className="btn btn--soft" aria-pressed={m === month} onClick={() => setMonth(m)}>
                {monthName(m)}
              </button>
            ))}
          </nav>
        ) : null}
        <p role="status">{silentText ? `Le son ne marche pas. ${silentText}` : null}</p>
        {!view.canPlay && view.entries.length > 0 ? <p className="empty-note">Consultation seule : les jeux de cet enfant ne peuvent pas être lancés avec votre accès.</p> : null}
        {shelves.length === 0 ? <p className="empty-note">Aucun jeu disponible dans la bibliothèque pour le moment.</p> : null}
        {shelves.map((shelf) => (
          <section key={shelf.code} className="shelf" aria-labelledby={`library-${shelf.code}`}>
            <h2 id={`library-${shelf.code}`}>{shelf.labelFr}</h2>
            <ul className="act-list" role="list">
              {shelf.entries.map((e) => (
                <li key={e.lessonVersionId} className="act-item">
                  <button
                    type="button"
                    className="act-card"
                    data-activity={e.lessonVersionId}
                    data-suggested={e.lessonVersionId === suggestedId ? "" : undefined}
                    disabled={!e.play}
                    onClick={() => start(e)}
                  >
                    <span className="act-card__art">
                      {e.cover ? (
                        <CoverFrame>
                          <img src={e.cover.src} alt="" width={e.cover.widthPx} height={e.cover.heightPx} loading="lazy" decoding="async" />
                        </CoverFrame>
                      ) : null}
                    </span>
                    <span className="act-card__title">{e.titleFr}</span>{" "}
                    {/* TEKA-V2-P07B (axe label-content-name-mismatch): the name comes from the card's own text; the short
                        visible date is replaced, for screen readers only, by the full date (libraryCardDateNameFr). */}
                    {e.date ? (
                      <>
                        <span className="muted" data-lesson-date={e.date} aria-hidden="true">
                          {libraryDateFr(e)}
                        </span>
                        <span className="sr-only">{libraryCardDateNameFr(e)}</span>
                      </>
                    ) : null}{" "}
                    <span className={`badge badge--${e.status}`}>
                      {e.status === "completed" ? <OriginalIcon name="check" /> : null}
                      {STATUS_FR[e.status]}
                      {e.status === "completed" && e.notAssessed ? ` · ${assessmentFr(e.assessed ?? 0, e.notAssessed)}` : null}
                    </span>
                    {e.doneEarlier ? (
                      <>
                        {" "}
                        <span className="badge badge--earlier" data-done-earlier="">
                          {DONE_EARLIER_FR}
                        </span>
                      </>
                    ) : null}
                  </button>
                  {e.intro ? (
                    <button type="button" className="ctl ctl--small act-card__listen" aria-label={`Écouter la présentation : ${e.titleFr}`} disabled={muted} onClick={() => listen(e)}>
                      <OriginalIcon name="sound" />
                    </button>
                  ) : null}
                  {e.play && e.status === "completed" ? (
                    <button type="button" className="link-btn" aria-label={`Recommencer : ${e.titleFr}`} onClick={() => start(e)}>
                      <OriginalIcon name="restart" />
                      Recommencer
                    </button>
                  ) : null}
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>
    </div>
  );
}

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
import { libraryCardNameFr, libraryDateFr } from "@/components/v2/pilot-family/copy";
import { OriginalIcon } from "@/components/v2/pilot-family/original";
import "@/components/v2/pilot-phase01/phase01.css";
import "@/components/v2/pilot-family/pilot-immersive.css";
import { LIBRARY_DOMAINS } from "./domains";
import { createRevisionRun } from "./revision";
import type { LibraryEntry, LibraryStatus, LibraryView } from "./types";

const STATUS_FR: Record<LibraryStatus, string> = { new: "Nouveau", "in-progress": "À reprendre", completed: "Fini" };

type Playing = { entry: LibraryEntry; n: number; run: ReturnType<typeof createRevisionRun> };

export interface PilotLibraryProps {
  view: LibraryView;
  homeHref: string;
  switchHref: string;
  mascotSrc?: string;
}

export function PilotLibrary({ view, homeHref, switchHref, mascotSrc }: PilotLibraryProps) {
  const [playing, setPlaying] = useState<Playing | null>(null);
  const [muted, setMuted] = useState(false);
  const [audio] = useState(() => createPilotAudioController());
  const heard = useSyncExternalStore(audio.subscribe, audio.getState, audio.getState);
  const count = useRef(0);
  const returnTo = useRef<string | null>(null);
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => () => audio.stop(), [audio]);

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
  const shelves = LIBRARY_DOMAINS.map((d) => ({ ...d, entries: view.entries.filter((e) => e.domain === d.code) })).filter((s) => s.entries.length > 0);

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
        <p role="status">{silentText ? `Le son ne marche pas. ${silentText}` : null}</p>
        {!view.canPlay && view.entries.length > 0 ? <p className="empty-note">Consultation seule : les jeux de cet enfant ne peuvent pas être lancés avec votre accès.</p> : null}
        {shelves.length === 0 ? <p className="empty-note">Aucun jeu disponible dans la bibliothèque pour le moment.</p> : null}
        {shelves.map((shelf) => (
          <section key={shelf.code} className="shelf" aria-labelledby={`library-${shelf.code}`}>
            <h2 id={`library-${shelf.code}`}>{shelf.labelFr}</h2>
            <ul className="act-list" role="list">
              {shelf.entries.map((e) => (
                <li key={e.lessonVersionId} className="act-item">
                  <button type="button" className="act-card" data-activity={e.lessonVersionId} aria-label={libraryCardNameFr(e, STATUS_FR[e.status])} disabled={!e.play} onClick={() => start(e)}>
                    <span className="act-card__art">
                      {e.cover ? (
                        <CoverFrame>
                          <img src={e.cover.src} alt="" width={e.cover.widthPx} height={e.cover.heightPx} />
                        </CoverFrame>
                      ) : null}
                    </span>
                    <span className="act-card__title">{e.titleFr}</span>{" "}
                    {e.date ? (
                      <span className="muted" data-lesson-date={e.date}>
                        {libraryDateFr(e)}
                      </span>
                    ) : null}{" "}
                    <span className={`badge badge--${e.status}`}>
                      {e.status === "completed" ? <OriginalIcon name="check" /> : null}
                      {STATUS_FR[e.status]}
                    </span>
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

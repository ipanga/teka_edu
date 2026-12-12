"use client";

/**
 * TEKA-V2-P03 family pilot view of ONE child (client). The routed page has already authorised the
 * child on the server (src/app/app/pilote/[childId]/page.tsx); everything shown here comes from the
 * pilot API through the shared transport (src/shared/contracts/v2/pilot-transport.ts), parsed, so
 * nothing the API might add (adults, other children, households) is rendered.
 *
 * - Child home (default for a placed child the adult may run): the Phase 01 composition (child bar,
 *   Oka and bubble, the large Jouer / Reprendre button, the day tiles). The DOM classes are the
 *   prototype's; their style is pilot-phase01/phase01.css.
 * - Parent zone (« Pour les parents »; default when there is nothing to play yet: unplaced,
 *   unavailable, disabled or read-only): fixed pilot day, placement (owner may choose PS / MS / GS
 *   through the existing Phase 02 enrollment route, fixture calendar only), the server's plans,
 *   read-only follow-up.
 * - Play: the shared player (src/components/v2/pilot/PilotPlayer.tsx), which owns the game bar
 *   (pause, replay, mute); its « Quitter le jeu » returns to the child home (run kept). The
 *   completion actions hold the parent exit (the child's profile).
 * - Reload / resume: the open lesson is kept in "?lecon=" (history.replaceState); a reload reads
 *   the run with GET and resumes it without writing anything.
 */
import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { Icon } from "@/components/ui/Icon";
import { Notice } from "@/components/ui/Notice";
import { createPilotAudioController } from "@/components/v2/pilot/audio";
import { CoverFrame } from "@/components/v2/pilot/PilotIntro";
import { PilotPlayer } from "@/components/v2/pilot/PilotPlayer";
import type { PilotTransitionHandler } from "@/components/v2/pilot/types";
import { mediaRefKey } from "@/shared/contracts/v2/media";
import {
  createPilotTransport,
  pilotEnrollmentBody,
  type PilotChildViewWire,
  type PilotGrade,
  type PilotPlanWire,
  type PilotRefusal,
  type PilotSessionWire,
} from "@/shared/contracts/v2/pilot-transport";
import "@/components/v2/pilot-phase01/phase01.css";
import { assessmentFr, FAMILY_COPY as C, GRADE_LABEL_FR, pilotDayFr, pilotInstantFr } from "./copy";
import { Brand, Mascot, OriginalIcon } from "./original";
import f from "./pilot-family.module.css";
// Global on purpose (a CSS module cannot reach the shell): every rule is keyed on a pilot attribute.
import "./pilot-immersive.css";

export interface PilotFamilyChildProps {
  childId: string;
  childName: string;
  /** Validated "?lecon=" of the request (reload / resume), or null. */
  initialLesson: string | null;
  /** TEKA-V2-P07B: open on « Pour les parents » (link « Changer de classe » of the profile page). */
  initialParent?: boolean;
  /** Server-built links (they carry the displayed household). */
  hrefs: { pilot: string; profile: string; library: string; mouse: string; calendar: string; progress: string };
  /** Server-read decorative artwork (data: URLs), each with a fallback. */
  avatarSrc?: string | null;
  mascotSrc?: string;
  /** Shown in the parent zone when the page switched the displayed household to the child's. */
  householdNote?: string | null;
}

type Phase = { kind: "loading" } | { kind: "refused"; refusal: PilotRefusal } | { kind: "ready"; view: PilotChildViewWire };
type Open = { mode: "play" | "follow"; session: PilotSessionWire };
type Cover = { src: string; widthPx: number; heightPx: number };
/** What a planned lesson's first introduction offers the child home: its picture and its voice. */
type Preview = { cover: Cover | null; intro: { src: string; transcriptFr: string } | null };

const LECON_PARAM = "lecon";

/** Keeps the open lesson in the address bar (no navigation, no server round trip). */
function setLessonInUrl(lesson: string | null): void {
  if (typeof window === "undefined") return;
  const url = new URL(window.location.href);
  if (lesson === null) url.searchParams.delete(LECON_PARAM);
  else url.searchParams.set(LECON_PARAM, lesson);
  window.history.replaceState(window.history.state, "", `${url.pathname}${url.search}`);
}

/** 409 lesson_not_available on a run whose edition was closed by a correction (or already ended that way). */
function isLessonUpdated(r: PilotRefusal): boolean {
  return r.code === "lesson_not_available" && r.fields.some((f) => f === "edition_closed" || f === "run_ended");
}

/**
 * TEKA-V2-P10B: the library link of the empty-day revision: its month and lesson (the library focuses that card). The
 * library re-derives everything on the server; it never records a game.
 */
function revisionHref(library: string, r: { lessonVersionId: string; date: string }): string {
  return `${library}${library.includes("?") ? "&" : "?"}mois=${r.date.slice(0, 7)}&lecon=${encodeURIComponent(r.lessonVersionId)}`;
}

export function PilotFamilyChild({ childId, childName, initialLesson, hrefs, avatarSrc = null, mascotSrc, householdNote = null, initialParent = false }: PilotFamilyChildProps) {
  const [phase, setPhase] = useState<Phase>({ kind: "loading" });
  const [open, setOpen] = useState<Open | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [message, setMessage] = useState<{ tone: "sage" | "ochre" | "danger"; text: string } | null>(null);
  const [stopped, setStopped] = useState<PilotRefusal | null>(null);
  /** True once the adult asked for the parent zone (or used its placement form). */
  const [parentAsked, setParentAsked] = useState(initialParent);
  const [previews, setPreviews] = useState<Record<string, Preview>>({});
  /** The child home's own audio channel (the player has its own). A clip's id is its lesson version id. */
  const [homeAudio] = useState(() => createPilotAudioController());
  const heard = useSyncExternalStore(homeAudio.subscribe, homeAudio.getState, homeAudio.getState);
  const rootRef = useRef<HTMLDivElement>(null);
  const firstLoad = useRef(true);

  const transport = useMemo(() => createPilotTransport({ childId, onRefused: (r) => setStopped(r) }), [childId]);

  const load = useCallback(
    async (lesson: string | null) => {
      const r = await transport.load(lesson);
      if (!r.ok) {
        setPhase({ kind: "refused", refusal: r.refusal });
        setOpen(null);
        return;
      }
      const view = r.data;
      setPhase({ kind: "ready", view });
      const s = view.enabled ? view.session : null;
      if (s && lesson && (s.snapshot !== null || !view.access.canWrite)) {
        // Resume after a reload: a run that exists is shown as stored; nothing is written.
        // (A writer whose run was never opened just sees the child home and taps « Jouer ».)
        setOpen({ mode: view.access.canWrite ? "play" : "follow", session: s });
      } else {
        setOpen(null);
        if (lesson) setLessonInUrl(null);
      }
    },
    [transport],
  );

  useEffect(() => {
    if (!firstLoad.current) return;
    firstLoad.current = false;
    void load(initialLesson);
  }, [load, initialLesson]);

  const view = phase.kind === "ready" ? phase.view : null;
  const childHomeAvailable =
    // Phase 07-A (owner test UX-B1): only a V2 enrollment can store a run; a V1 level mapping alone opens the parent
    // screen, where the class is confirmed in one step, instead of a child home that wrongly said "no game today".
    view !== null && view.enabled && view.access.canWrite && view.placement.source === "v2_enrollment";
  const screen = phase.kind !== "ready" ? phase.kind : open?.mode === "play" ? "play" : parentAsked || !childHomeAvailable ? "parent" : "home";
  const openLesson = open?.session.lessonVersionId ?? null;

  // Move focus to the screen's own target when the screen (or the followed lesson) changes.
  useEffect(() => {
    rootRef.current?.querySelector<HTMLElement>("[data-autofocus]")?.focus({ preventScroll: true });
  }, [screen, openLesson]);

  // Pictures and voice of the day's games: a pure read of each planned lesson; without them, text only.
  const planIds = view?.enabled ? view.plans.map((p) => p.lessonVersionId).join(" ") : "";
  useEffect(() => {
    if (planIds === "") return;
    let live = true;
    for (const id of planIds.split(" ")) {
      void transport.load(id).then((r) => {
        if (!live || !r.ok || !r.data.session) return;
        const { lesson, media } = r.data.session;
        const first = lesson.content.activities[0];
        if (!first) return;
        const preview: Preview = {
          cover: media.illustrations[mediaRefKey(first.introIllustration)] ?? null,
          intro: media.audio[mediaRefKey(first.introAudio)] ?? null,
        };
        setPreviews((p) => ({ ...p, [id]: preview }));
      });
    }
    return () => {
      live = false;
    };
  }, [planIds, transport]);

  // Nothing said on the child home carries over to another screen.
  useEffect(() => () => homeAudio.stop(), [homeAudio, screen]);

  /**
   * Opens a plan's lesson. `replayFromKey`: the key of the COMPLETED run the parent asked to restart (the plan's
   * run key, or the completed snapshot on screen); the server creates at most one new run per completed run and
   * answers every resend with that same run.
   */
  const choosePlan = async (plan: Pick<PilotPlanWire, "lessonVersionId">, replayFromKey: string | null = null) => {
    if (!view || busy) return;
    setMessage(null);
    setStopped(null);
    setBusy(C.opening);
    try {
      if (view.access.canWrite) {
        const r = await transport.open(plan.lessonVersionId, replayFromKey);
        if (!r.ok) {
          if (r.refusal.kind === "not_found" || r.refusal.kind === "signed_out" || r.refusal.kind === "archived") setPhase({ kind: "refused", refusal: r.refusal });
          else setMessage({ tone: "danger", text: C.refusal[r.refusal.kind] });
          return;
        }
        setLessonInUrl(plan.lessonVersionId);
        setOpen({ mode: "play", session: r.data });
      } else {
        const r = await transport.load(plan.lessonVersionId);
        if (!r.ok) {
          setMessage({ tone: "danger", text: C.refusal[r.refusal.kind] });
          return;
        }
        setPhase({ kind: "ready", view: r.data });
        if (!r.data.session) {
          setMessage({ tone: "ochre", text: C.refusal.conflict });
          return;
        }
        setLessonInUrl(plan.lessonVersionId);
        setOpen({ mode: "follow", session: r.data.session });
      }
    } finally {
      setBusy(null);
    }
  };

  /** Child exit, completion "back" and parent-zone return: the run stays stored; the view is read again. */
  const backToPlans = async () => {
    setParentAsked(false);
    setMessage(null);
    setOpen(null);
    setStopped(null);
    setLessonInUrl(null);
    await load(null);
  };

  /**
   * « Recommencer » on the completion screen: a replay of the run the player just completed. Its key is the
   * opened session's snapshot key (the player advances that same run; the key never changes within a run), and
   * the server checks that this run is completed.
   */
  const replayOpen = async () => {
    const s = open?.session;
    if (!s || s.snapshot === null) return;
    await choosePlan({ lessonVersionId: s.lessonVersionId }, s.snapshot.key);
  };

  const onTransition: PilotTransitionHandler = useCallback((request) => transport.transition(request), [transport]);

  /* ------------------------------------------------------------------ render */

  const gradeCode = view?.placement.gradeCode ?? null;
  // The prototype has two grade colours: sky for GS, sun for the younger sections.
  const gradeClass = gradeCode === "GS" ? "grade-gs" : "grade-ps";
  const mascot = mascotSrc ?? null;
  const notices = (
    <>
      {message ? (
        <Notice tone={message.tone} icon={message.tone === "sage" ? "info" : "alert"} role={message.tone === "danger" ? "alert" : "status"}>
          <p>{message.text}</p>
        </Notice>
      ) : null}
      {busy ? (
        <p className="muted" role="status">
          {busy}
        </p>
      ) : null}
    </>
  );

  if (phase.kind === "loading" || phase.kind === "refused") {
    return (
      <div className="teka-phase01" ref={rootRef} data-pilot-parent="">
        <div className="screen screen--loading">
          {phase.kind === "loading" ? (
            <p role="status">{C.loading}</p>
          ) : (
            <div className={f.stack}>
              <Notice tone="danger" icon="alert" role="alert">
                <p>{C.refusal[phase.refusal.kind]}</p>
              </Notice>
              <div className={`${f.row} ${f.center}`}>
                <button type="button" className="btn btn--soft" onClick={() => void load(null)}>
                  <Icon name="refresh" />
                  {C.reload}
                </button>
                <Link className={`btn btn--soft ${f.linkButton}`} href={hrefs.pilot}>
                  <OriginalIcon name="back" />
                  {C.childBack}
                </Link>
              </div>
            </div>
          )}
        </div>
      </div>
    );
  }

  const v = phase.view;
  const dayFr = pilotDayFr(v.date.day);

  /* ---------------- play */
  if (open && open.mode === "play" && open.session.snapshot) {
    const s = open.session;
    const snapshot = s.snapshot!;
    return (
      // data-pilot-immersive: while this screen is mounted, pilot-immersive.css hides the family shell.
      // The player brings its own .teka-phase01 wrapper and game bar.
      <div ref={rootRef} data-pilot-immersive="">
        <section aria-label={C.childModeRegion}>
          <h2 className="sr-only" tabIndex={-1} data-autofocus="">
            {C.childModeRegion} : {s.lesson.content.titleFr}
          </h2>
          {stopped && isLessonUpdated(stopped) ? (
            // TEKA-V2-P07B: a run on a corrected (superseded, « closed ») version was ended as-is by the server; the
            // garden now offers the corrected version. Plain words for the child, no « reload the page ».
            <div className="teka-phase01">
              <div className="screen screen--error">
                <Notice tone="ochre" icon="info" role="status">
                  <p>{C.lessonUpdated}</p>
                </Notice>
                <button type="button" className="btn btn--primary" onClick={() => void backToPlans()}>
                  <OriginalIcon name="back" />
                  {C.lessonUpdatedBack}
                </button>
              </div>
            </div>
          ) : stopped ? (
            <div className="teka-phase01">
              <div className="screen screen--error">
                <Notice tone="danger" icon="alert" role="alert">
                  <p>
                    {C.playerStopped} {C.refusal[stopped.kind]}
                  </p>
                </Notice>
                <button type="button" className="btn btn--soft" onClick={() => void backToPlans()}>
                  <OriginalIcon name="back" />
                  {C.childExit}
                </button>
              </div>
            </div>
          ) : (
            <PilotPlayer
              key={`${s.lessonVersionId}:${snapshot.key}`}
              lesson={s.lesson}
              snapshot={snapshot}
              media={s.media}
              onTransition={onTransition}
              titleLevel={2}
              mascotSrc={mascotSrc}
              onExit={() => void backToPlans()}
              completionActions={
                <div className={`${f.row} ${f.center}`}>
                  <button type="button" className="btn btn--primary" onClick={() => void backToPlans()}>
                    {C.completionBack}
                  </button>
                  {v.access.canWrite ? (
                    <button type="button" className="btn btn--soft" disabled={busy !== null} onClick={() => void replayOpen()}>
                      <OriginalIcon name="restart" />
                      {C.completionReplay}
                    </button>
                  ) : null}
                  <Link className="btn btn--soft" href={hrefs.profile}>
                    {C.parentExit}
                  </Link>
                </div>
              }
            />
          )}
        </section>
      </div>
    );
  }

  /* ---------------- child home */
  if (screen === "home") {
    // A run to resume first, then a new lesson, else a replay of the first finished one.
    const next = v.plans.find((p) => p.run !== null && p.run.stage !== "complete") ?? v.plans.find((p) => p.run === null) ?? v.plans[0] ?? null;
    const done = next?.run?.stage === "complete";
    const label = next === null ? "" : done ? C.playAgain : next.run === null ? C.play : C.resume;
    // A vacation learning day only offers optional activities: the words never imply an obligation.
    const vacation = v.plans.some((p) => p.duringVacation);
    // TEKA-V2-P10B: an empty day offers the latest earlier library lesson as a revision (played in the library: nothing recorded).
    const revision = next === null ? (v.revision ?? null) : null;
    const greeting =
      next === null ? (revision ? C.greetingRevision(childName) : C.greetingEmpty(childName)) : done ? C.greetingDone(childName) : vacation ? C.greetingVacation(childName) : C.greeting(childName);
    const preview = next ? previews[next.lessonVersionId] : undefined;
    const nextCover = preview?.cover;
    const intro = preview?.intro ?? null;
    // The clip last asked for (« Son » or a card): the bubble, the fallback and the retry follow it.
    const heardId = heard.clipId;
    const heardIntro = heardId === null ? null : (previews[heardId]?.intro ?? null);
    const speaking = heardIntro !== null && (heard.status === "loading" || heard.status === "playing");
    // A real failure only: never while idle, and never when there is no clip to hear.
    const failedIntro = heard.status === "error" || heard.status === "blocked" ? heardIntro : null;
    // Stopping first reloads the source, so that a failed clip can be tried again.
    const playIntro = (lesson: string) => {
      const clip = previews[lesson]?.intro;
      if (!clip) return;
      homeAudio.stop();
      void homeAudio.play(lesson, clip.src);
    };
    return (
      <div className="teka-phase01" ref={rootRef} data-pilot-immersive="">
        <div className={`screen screen--home ${gradeClass}`}>
          <header className="child-bar">
            <div className="who">
              {avatarSrc ? (
                <span className={`who__avatar ${f.avatar}`}>
                  <svg viewBox="0 0 150 150" aria-hidden="true" focusable="false">
                    <circle cx="75" cy="75" r="73" fill="#fff" stroke="#4A3426" strokeWidth="4" />
                  </svg>
                  <img src={avatarSrc} alt="" draggable={false} />
                </span>
              ) : (
                <span className={`who__avatar ${f.smallInitial}`} aria-hidden="true">
                  {(Array.from(childName)[0] ?? "?").toLocaleUpperCase("fr-FR")}
                </span>
              )}
              <span className="who__name">{childName}</span>
              {gradeCode ? <span className="chip">{GRADE_LABEL_FR[gradeCode]}</span> : null}
            </div>
            <div className="bar-actions">
              <button
                type="button"
                className={`ctl ${f.homeSound}`}
                aria-label={speaking ? C.soundStop : C.soundListen}
                disabled={!speaking && intro === null}
                onClick={() => {
                  if (speaking) homeAudio.stop();
                  else if (next) playIntro(next.lessonVersionId);
                }}
              >
                <OriginalIcon name={speaking ? "mute" : "sound"} className="icon icon--lg" />
                <span className="ctl__label">{C.soundOn}</span>
              </button>
              <Link className="btn btn--parent" href={hrefs.pilot} aria-label={C.switchChild}>
                <OriginalIcon name="people" />
                <span>{C.switchChild}</span>
              </Link>
            </div>
          </header>
          {failedIntro && heardId !== null ? (
            <div className="nosound" role="region" aria-label={C.soundRegion}>
              <span className="nosound__icon" aria-hidden="true">
                <OriginalIcon name="mute" className="icon icon--xl" />
              </span>
              {/* The words of the clip, written, so the instruction does not depend on hearing it. */}
              <p className="nosound__text" role="status">
                {C.soundFailed} {failedIntro.transcriptFr}
              </p>
              <div className="nosound__actions">
                <button type="button" className="btn btn--primary" onClick={() => playIntro(heardId)}>
                  <OriginalIcon name="sound" className="icon icon--lg" />
                  <span>{C.soundRetry}</span>
                </button>
              </div>
            </div>
          ) : null}
          {notices}
          <section className={`hero ${f.homeHero}`}>
            {/* While the voice plays, the bubble shows what it says. */}
            <Mascot src={mascot} text={speaking ? heardIntro.transcriptFr : greeting} />
            <div className="hero__action">
              {next ? (
                <>
                  <button
                    type="button"
                    className="play-btn"
                    data-autofocus=""
                    disabled={busy !== null}
                    aria-label={C.playName(label, next.titleFr)}
                    onClick={() => void choosePlan(next, done && next.run ? next.run.key : null)}
                  >
                    <OriginalIcon name="play" className="icon play-btn__icon" />
                    <span className="play-btn__label">{label}</span>
                  </button>
                  <p className="hero__next">
                    {nextCover ? <img src={nextCover.src} alt="" /> : null}
                    {next.titleFr}
                  </p>
                  {vacation ? (
                    <p className="badge" data-vacation="">
                      {C.vacationLabel}
                    </p>
                  ) : null}
                </>
              ) : (
                <>
                  <p className="empty-note" data-empty-day="">
                    {C.plansEmpty}
                    {revision ? ` ${C.revisionInvite(revision.titleFr)}` : v.date.source !== "fixture" ? ` ${C.plansEmptyRevise}` : null}
                  </p>
                  {revision ? (
                    <Link className="btn btn--primary" href={revisionHref(hrefs.library, revision)} aria-label={C.revisionPlayName(revision.titleFr)} data-action="revision">
                      <OriginalIcon name="restart" />
                      <span>{C.revisionPlay}</span>
                    </Link>
                  ) : null}
                </>
              )}
            </div>
          </section>
          {v.plans.length > 0 ? (
            <section className="today" aria-labelledby="pilot-today-h">
              <h2 id="pilot-today-h">{C.today}</h2>
              <ul className="act-list" role="list">
                {v.plans.map((p) => (
                  <DayTile
                  key={p.lessonVersionId}
                  plan={p}
                  cover={previews[p.lessonVersionId]?.cover ?? null}
                  busy={busy !== null}
                  onChoose={(key) => void choosePlan(p, key)}
                  onListen={previews[p.lessonVersionId]?.intro ? () => playIntro(p.lessonVersionId) : null}
                />
                ))}
              </ul>
            </section>
          ) : null}
          <nav className="home-nav" aria-label={C.parentZone}>
            <Link className={`tile tile--library ${f.linkButton}`} href={hrefs.library} data-action="library">
              <OriginalIcon name="books" className="icon tile__icon" />
              <span>Bibliothèque</span>
            </Link>
            <Link className={`tile tile--tuto ${f.linkButton}`} href={hrefs.mouse} data-action="tutorial">
              <OriginalIcon name="mouse" className="icon tile__icon" />
              <span>Apprendre la souris</span>
            </Link>
            <button
              type="button"
              className="tile"
              onClick={() => {
                setMessage(null);
                setParentAsked(true);
              }}
            >
              <OriginalIcon name="people" className="icon tile__icon" />
              <span>{C.parentZone}</span>
            </button>
          </nav>
        </div>
      </div>
    );
  }

  /* ---------------- parent zone */
  return (
    <div className="teka-phase01" ref={rootRef} data-pilot-parent="">
      <div className="screen screen--parent">
        <header className="parent-bar">
          <Brand mascotSrc={mascot} />
        </header>
        <div className={`parent-body ${f.stack}`}>
          <h2 tabIndex={-1} data-autofocus={open ? undefined : ""}>
            {C.parentZoneHeading(childName)}
          </h2>
          <div className={f.row}>
            {childHomeAvailable ? (
              <button type="button" className="btn btn--primary" onClick={() => void backToPlans()}>
                <OriginalIcon name="play" />
                {C.backToHome}
              </button>
            ) : null}
            <Link className={`btn btn--soft ${f.linkButton}`} href={hrefs.pilot}>
              <OriginalIcon name="people" />
              {C.switchChild}
            </Link>
            <Link className={`btn btn--soft ${f.linkButton}`} href={hrefs.calendar}>
              <Icon name="calendar" />
              {C.calendarLink}
            </Link>
            <Link className={`btn btn--soft ${f.linkButton}`} href={hrefs.progress}>
              <Icon name="chart" />
              {C.progressLink}
            </Link>
            <Link className={`btn btn--soft ${f.linkButton}`} href={hrefs.library}>
              <OriginalIcon name="books" />
              {C.libraryLink}
            </Link>
            <Link className={`btn btn--soft ${f.linkButton}`} href={hrefs.profile}>
              <Icon name="edit" />
              {C.childProfile}
            </Link>
          </div>
          {householdNote ? (
            <Notice tone="sage" icon="home" role="status">
              <p>{householdNote}</p>
            </Notice>
          ) : null}
          <p className="muted" data-school-day={v.date.day}>
            <Icon name="calendar" /> {v.date.programme ? C.programmeDay(v.date.programme.pilotDay, v.date.programme.pilotDays, dayFr) : C.schoolDay(dayFr)}
          </p>
          {notices}

          {!v.enabled ? (
            <Notice tone="sage" icon="info" role="status">
              <p>{C.disabled}</p>
            </Notice>
          ) : (
            <>
              {!v.access.canWrite ? (
                <Notice tone="sage" icon="lock" role="note">
                  <p>{C.readOnlyNotice}</p>
                </Notice>
              ) : !v.access.canEnroll ? (
                <Notice tone="sage" icon="lock" role="note">
                  <p>{C.recordNotice}</p>
                </Notice>
              ) : null}

              <Placement
                key={`${v.placement.source}:${v.placement.gradeCode ?? "-"}:${v.placement.enrollmentId ?? "-"}`}
                view={v}
                busy={busy !== null}
                onEnroll={async (grade) => {
                  const body = pilotEnrollmentBody(v.enrollmentOffer, v.placement, grade);
                  // Stay in the parent zone so that the outcome is read here.
                  setParentAsked(true);
                  if (!body) {
                    setMessage({ tone: "danger", text: C.enrollRefusedCalendar });
                    return;
                  }
                  setMessage(null);
                  setBusy(C.enrollSaving);
                  try {
                    const r = await transport.enroll(body);
                    if (!r.ok) {
                      const text = r.refusal.fields.includes("v2_enrollment_unavailable") ? C.enrollUnavailable : C.refusal[r.refusal.kind];
                      setMessage({ tone: "danger", text });
                      // Unknown outcome or changed facts: read the current state again (never re-send).
                      if (r.refusal.kind === "unavailable" || r.refusal.kind === "conflict") await load(null);
                      return;
                    }
                    await load(null);
                    setMessage({ tone: "sage", text: r.data.outcome === "unchanged" ? C.enrollUnchanged : C.enrollDone });
                  } finally {
                    setBusy(null);
                  }
                }}
              />

              {open && open.mode === "follow" ? <FollowUp session={open.session} onClose={() => void backToPlans()} /> : null}

              <section className={f.stack} aria-labelledby="pilot-plans-h">
                <h2 id="pilot-plans-h">{C.plansHeading(dayFr)}</h2>
                {v.plans.some((p) => p.duringVacation) ? (
                  <Notice tone="sage" icon="calendar" role="note">
                    <p data-vacation="">
                      <strong>{C.vacationLabel}.</strong> {C.vacationNote}
                    </p>
                  </Notice>
                ) : null}
                {v.plans.length === 0 ? (
                  v.placement.source === "v2_enrollment" ? (
                    <>
                      <p className="muted" data-empty-day="">
                        {C.plansEmptyParent}
                      </p>
                      {v.revision ? (
                        <p>
                          {C.revisionParent(v.revision.titleFr, pilotDayFr(v.revision.date))}{" "}
                          <Link href={revisionHref(hrefs.library, v.revision)} data-action="revision">
                            {C.revisionParentLink}
                          </Link>
                        </p>
                      ) : null}
                    </>
                  ) : (
                    <p className="muted">{C.plansNeedPlacement}</p>
                  )
                ) : (
                  <ul className={f.planList} role="list" aria-label={C.plansHeading(dayFr)}>
                    {v.plans.map((p) => (
                      <PlanItem key={p.lessonVersionId} plan={p} canWrite={v.access.canWrite} busy={busy !== null} childName={childName} onChoose={(replayFromKey) => void choosePlan(p, replayFromKey)} />
                    ))}
                  </ul>
                )}
              </section>
            </>
          )}
        </div>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ parts */

/**
 * TEKA-V2-P07D (review MAJOR-1): a finished run is « Terminée » (with « dont N non évaluée(s) » when activities were
 * passed without a result), except when nothing could be assessed: it is then not done and is offered again.
 */
function finishedFr(run: { notAssessed?: number; assessed?: number; unassessed?: true }): string {
  return run.unassessed ? C.runUnassessed : run.notAssessed ? `${C.runComplete} : ${assessmentFr(run.assessed ?? 0, run.notAssessed)}` : C.runComplete;
}

/** The same fields from a run snapshot (server rule: family.ts assessmentOf). */
function snapshotAssessment(skipped: readonly string[] | undefined, activities: readonly { kind: string }[], index: number): { notAssessed?: number; assessed?: number; unassessed?: true } {
  const n = skipped?.length ?? 0;
  if (n === 0) return {};
  const assessed = Math.max(activities.slice(0, index).filter((a) => a.kind !== "guided_practice").length - n, 0);
  return { notAssessed: n, assessed, ...(assessed === 0 ? { unassessed: true as const } : {}) };
}

function runStatus(plan: PilotPlanWire): string {
  const run = plan.run;
  return run === null ? C.runNone : run.stage === "complete" ? finishedFr(run) : C.runProgress(run.activityIndex, plan.activityCount);
}

/** The prototype's activity card for one planned lesson of the day (real title, resolved picture). */
function DayTile({
  plan,
  cover,
  busy,
  onChoose,
  onListen,
}: {
  plan: PilotPlanWire;
  cover: Cover | null;
  busy: boolean;
  onChoose: (replayFromKey: string | null) => void;
  /** null: no local intro clip for this lesson, so no listen button. */
  onListen: (() => void) | null;
}) {
  const run = plan.run;
  const complete = run?.stage === "complete";
  const label = complete ? C.replay : run === null ? C.start : C.resume;
  const badge = complete && !run.unassessed ? "completed" : run === null ? "new" : "in-progress";
  const status = runStatus(plan);
  return (
    <li className="act-item">
      <h3 className="sr-only">{plan.titleFr}</h3>
      <button
        type="button"
        className="act-card"
        disabled={busy}
        onClick={() => onChoose(complete && run ? run.key : null)}
      >
        {/* Named by its content (no aria-label): the hidden action, then the visible title and status. */}
        <span className="sr-only">{label}</span>{" "}
        <span className="act-card__art">
          {cover ? (
            <CoverFrame>
              <img src={cover.src} alt="" width={cover.widthPx} height={cover.heightPx} />
            </CoverFrame>
          ) : null}
        </span>
        <span className="act-card__title">{plan.titleFr}</span>{" "}
        <strong className={`badge badge--${badge}`}>
          {complete ? <OriginalIcon name="check" /> : null}
          {status}
        </strong>
      </button>
      {onListen ? (
        <button type="button" className="ctl ctl--small act-card__listen" aria-label={C.listenIntro(plan.titleFr)} onClick={onListen}>
          <OriginalIcon name="sound" />
        </button>
      ) : null}
    </li>
  );
}

function Placement({ view, busy, onEnroll }: { view: PilotChildViewWire; busy: boolean; onEnroll: (grade: PilotGrade) => Promise<void> }) {
  const p = view.placement;
  const offer = view.access.canEnroll ? view.enrollmentOffer : null;
  const [grade, setGrade] = useState<PilotGrade | null>(p.gradeCode);
  const gradeLabel = p.gradeCode ? GRADE_LABEL_FR[p.gradeCode] : null;
  return (
    <section className={f.panel} aria-labelledby="pilot-placement-h">
      <h2 id="pilot-placement-h">{C.placementHeading}</h2>
      <p>{C.placement(p.source, gradeLabel)}</p>
      {p.calendar && p.academicYearId ? <p className="muted">{C.placementCalendar(p.academicYearId)}</p> : null}
      {offer ? (
        <form
          className={f.stack}
          onSubmit={(e) => {
            e.preventDefault();
            if (grade) void onEnroll(grade);
          }}
        >
          <p className="muted">{C.placementOwnerHint}</p>
          <fieldset className={f.stack} disabled={busy}>
            <legend>{C.enrollLegend}</legend>
            <div className={f.gradeSet}>
              {offer.gradeCodes.map((g) => (
                <label key={g} className={f.gradeOption}>
                  <input type="radio" name="pilot-grade" value={g} checked={grade === g} onChange={() => setGrade(g)} />
                  {GRADE_LABEL_FR[g]}
                </label>
              ))}
            </div>
          </fieldset>
          <div className={f.row}>
            <button type="submit" className="btn btn--primary" disabled={busy || grade === null || (p.source === "v2_enrollment" && grade === p.gradeCode)}>
              {p.source === "v2_enrollment" ? C.enrollChange : C.enrollSubmit}
            </button>
          </div>
        </form>
      ) : !view.access.canEnroll && (p.source === "none" || p.source === "v1_level_mapping") ? (
        <p className="muted">{C.placementReadOnly}</p>
      ) : null}
    </section>
  );
}

function PlanItem({
  plan,
  canWrite,
  busy,
  childName,
  onChoose,
}: {
  plan: PilotPlanWire;
  canWrite: boolean;
  busy: boolean;
  childName: string;
  /** null: start / resume / view; a run key: replay from that completed run. */
  onChoose: (replayFromKey: string | null) => void;
}) {
  const run = plan.run;
  const headingId = `pilot-plan-${plan.slot}`;
  return (
    <li className={f.panel} aria-labelledby={headingId}>
      <h3 id={headingId}>{plan.titleFr}</h3>
      <p className="muted">{C.planMeta(GRADE_LABEL_FR[plan.gradeCode], pilotDayFr(plan.date), plan.activityCount, plan.duringVacation)}</p>
      <p>{plan.summaryFr}</p>
      <p>
        <strong>{runStatus(plan)}</strong>
      </p>
      <div className={f.row}>
        {canWrite ? (
          run?.stage === "complete" ? (
            <button type="button" className="btn btn--primary" disabled={busy} onClick={() => onChoose(run.key)}>
              <Icon name="refresh" />
              {C.replay}
              <span className="sr-only"> : {plan.titleFr}, avec {childName}</span>
            </button>
          ) : (
            <button type="button" className="btn btn--primary" disabled={busy} onClick={() => onChoose(null)}>
              <Icon name="sun" />
              {run === null ? C.start : C.resume}
              <span className="sr-only"> : {plan.titleFr}, avec {childName}</span>
            </button>
          )
        ) : (
          <button type="button" className="btn btn--soft" disabled={busy} onClick={() => onChoose(null)}>
            <Icon name="book" />
            {C.view}
            <span className="sr-only"> : {plan.titleFr}</span>
          </button>
        )}
      </div>
    </li>
  );
}

function FollowUp({ session, onClose }: { session: PilotSessionWire; onClose: () => void }) {
  const lesson = session.lesson.content;
  const count = lesson.activities.length;
  const s = session.snapshot;
  return (
    <section className={f.panel} aria-labelledby="pilot-follow-h">
      <h2 id="pilot-follow-h" tabIndex={-1} data-autofocus="">
        {C.followHeading} : {lesson.titleFr}
      </h2>
      <p>{lesson.parentSummaryFr}</p>
      <p>
        <strong>{s === null ? C.followNotStarted : s.stage === "complete" ? finishedFr(snapshotAssessment(s.notAssessed, lesson.activities, s.activityIndex)) : C.runProgress(s.activityIndex, count)}</strong>
      </p>
      <h3>{C.historyHeading}</h3>
      {session.history.length === 0 ? (
        <p className="muted">{C.historyEmpty}</p>
      ) : (
        <ul className="history">
          {session.history.map((h, i) => (
            <li key={`${h.startedAt}-${i}`}>
              <span>{C.historyEntry(pilotInstantFr(h.startedAt), h.completedAt ? pilotInstantFr(h.completedAt) : null, h.replay)}</span>
              <span className="small muted">{h.stage === "complete" ? finishedFr(h) : C.runProgress(h.activityIndex, count)}</span>
            </li>
          ))}
        </ul>
      )}
      <p className="muted">{C.historyNote}</p>
      <div className={f.row}>
        <button type="button" className="btn btn--soft" onClick={onClose}>
          <Icon name="back" />
          {C.followClose}
        </button>
      </div>
    </section>
  );
}

"use client";

/**
 * TEKA-V2-P03 family pilot view of ONE child (client). The routed page has already authorised the
 * child on the server (src/app/app/pilote/[childId]/page.tsx); everything shown here comes from the
 * pilot API through the shared transport (src/shared/contracts/v2/pilot-transport.ts), parsed, so
 * nothing the API might add (adults, other children, households) is rendered.
 *
 * - Parent mode: fixed pilot day, placement (owner may choose PS / MS / GS through the existing
 *   Phase 02 enrollment route, fixture calendar only), the server's plans, read-only follow-up.
 * - Child mode: the shared player (src/components/v2/pilot/PilotPlayer.tsx) with a child exit
 *   (back to the plans, run kept) and a parent exit (the child's profile).
 * - Reload / resume: the open lesson is kept in "?lecon=" (history.replaceState); a reload reads
 *   the run with GET and resumes it without writing anything.
 */
import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState, type RefObject } from "react";
import { Icon } from "@/components/ui/Icon";
import { Notice } from "@/components/ui/Notice";
import { PilotPlayer } from "@/components/v2/pilot/PilotPlayer";
import type { PilotTransitionHandler } from "@/components/v2/pilot/types";
import {
  createPilotTransport,
  pilotEnrollmentBody,
  type PilotChildViewWire,
  type PilotGrade,
  type PilotPlanWire,
  type PilotRefusal,
  type PilotSessionWire,
} from "@/shared/contracts/v2/pilot-transport";
import { FAMILY_COPY as C, GRADE_LABEL_FR, pilotDayFr, pilotInstantFr } from "./copy";
import f from "./pilot-family.module.css";
// Global on purpose (a CSS module cannot reach the shell): every rule is keyed on [data-pilot-immersive].
import "./pilot-immersive.css";

export interface PilotFamilyChildProps {
  childId: string;
  childName: string;
  /** Validated "?lecon=" of the request (reload / resume), or null. */
  initialLesson: string | null;
  /** Server-built links (they carry the displayed household). */
  hrefs: { pilot: string; profile: string };
}

type Phase = { kind: "loading" } | { kind: "refused"; refusal: PilotRefusal } | { kind: "ready"; view: PilotChildViewWire };
type Open = { mode: "play" | "follow"; session: PilotSessionWire };

const LECON_PARAM = "lecon";

/** Keeps the open lesson in the address bar (no navigation, no server round trip). */
function setLessonInUrl(lesson: string | null): void {
  if (typeof window === "undefined") return;
  const url = new URL(window.location.href);
  if (lesson === null) url.searchParams.delete(LECON_PARAM);
  else url.searchParams.set(LECON_PARAM, lesson);
  window.history.replaceState(window.history.state, "", `${url.pathname}${url.search}`);
}

export function PilotFamilyChild({ childId, childName, initialLesson, hrefs }: PilotFamilyChildProps) {
  const [phase, setPhase] = useState<Phase>({ kind: "loading" });
  const [open, setOpen] = useState<Open | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [message, setMessage] = useState<{ tone: "sage" | "ochre" | "danger"; text: string } | null>(null);
  const [stopped, setStopped] = useState<PilotRefusal | null>(null);
  const headingRef = useRef<HTMLHeadingElement>(null);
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
        // (A writer whose run was never opened just sees the plans and taps « Commencer ».)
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

  // Move focus to the section heading when switching between parent and child mode.
  useEffect(() => {
    headingRef.current?.focus();
  }, [open?.mode, open?.session.lessonVersionId]);

  const view = phase.kind === "ready" ? phase.view : null;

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

  /** Child exit and completion "back": the run stays stored; the plans are read again. */
  const backToPlans = async () => {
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

  if (phase.kind === "loading") {
    return (
      <p className="muted" role="status">
        {C.loading}
      </p>
    );
  }

  if (phase.kind === "refused") {
    return (
      <div className="stack-lg">
        <Notice tone="danger" icon="alert" role="alert">
          <p>{C.refusal[phase.refusal.kind]}</p>
        </Notice>
        <div className="row">
          <button type="button" className="btn btn-secondary" onClick={() => void load(null)}>
            <Icon name="refresh" />
            {C.reload}
          </button>
          <Link className="btn btn-secondary" href={hrefs.pilot}>
            <Icon name="back" />
            {C.childBack}
          </Link>
        </div>
      </div>
    );
  }

  const v = phase.view;
  const dayFr = pilotDayFr(v.date.day);

  /* ---------------- child mode */
  if (open && open.mode === "play" && open.session.snapshot) {
    const s = open.session;
    const snapshot = s.snapshot!;
    return (
      // data-pilot-immersive: while this section is mounted, pilot-immersive.css hides the family shell
      // (navigation, account e-mail, child header). Nothing else changes: no fullscreen, no focus trap.
      <section className={f.session} aria-label={C.childModeRegion} data-pilot-immersive="">
        <h2 className="sr-only" tabIndex={-1} ref={headingRef}>
          {C.childModeRegion} : {s.lesson.content.titleFr}
        </h2>
        <div className={f.sessionBar}>
          <button type="button" className={f.sessionExit} onClick={() => void backToPlans()}>
            <Icon name="back" />
            {C.childExit}
          </button>
          <p className={f.sessionNote}>{C.childExitNote}</p>
          <Link className={f.sessionParent} href={hrefs.profile}>
            <Icon name="user" />
            {C.parentExit}
          </Link>
        </div>
        {stopped ? (
          <Notice tone="danger" icon="alert" role="alert">
            <p>
              {C.playerStopped} {C.refusal[stopped.kind]}
            </p>
          </Notice>
        ) : (
          <PilotPlayer
            key={`${s.lessonVersionId}:${snapshot.key}`}
            lesson={s.lesson}
            snapshot={snapshot}
            media={s.media}
            onTransition={onTransition}
            titleLevel={2}
            completionActions={
              <div className="row">
                <button type="button" className="btn btn-primary" onClick={() => void backToPlans()}>
                  {C.completionBack}
                </button>
                {v.access.canWrite ? (
                  <button type="button" className="btn btn-secondary" disabled={busy !== null} onClick={() => void replayOpen()}>
                    <Icon name="refresh" />
                    {C.completionReplay}
                  </button>
                ) : null}
                <Link className="btn btn-secondary" href={hrefs.profile}>
                  {C.parentExit}
                </Link>
              </div>
            }
          />
        )}
      </section>
    );
  }

  /* ---------------- parent mode */
  return (
    <div className={`stack-lg ${f.parent}`}>
      <Notice tone="ochre" icon="calendar" role="note">
        <p>
          <strong>{C.fixtureDay(dayFr)}</strong> {C.fixtureDayNote}
        </p>
      </Notice>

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

          {open && open.mode === "follow" ? <FollowUp session={open.session} headingRef={headingRef} onClose={() => void backToPlans()} /> : null}

          <section className={`stack ${f.plans}`} aria-labelledby="pilot-plans-h">
            <h2 id="pilot-plans-h" tabIndex={-1} ref={open ? undefined : headingRef}>
              {C.plansHeading(dayFr)}
            </h2>
            {v.plans.length === 0 ? (
              <p className={`muted ${f.plansEmpty}`}>{v.placement.source === "none" || v.placement.source === "unavailable" ? C.plansNeedPlacement : C.plansEmpty}</p>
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
  );
}

/* ------------------------------------------------------------------ parts */

function Placement({ view, busy, onEnroll }: { view: PilotChildViewWire; busy: boolean; onEnroll: (grade: PilotGrade) => Promise<void> }) {
  const p = view.placement;
  const offer = view.access.canEnroll ? view.enrollmentOffer : null;
  const [grade, setGrade] = useState<PilotGrade | null>(p.gradeCode);
  const gradeLabel = p.gradeCode ? GRADE_LABEL_FR[p.gradeCode] : null;
  return (
    <section className={`card stack ${f.placement}`} aria-labelledby="pilot-placement-h">
      <h2 id="pilot-placement-h">{C.placementHeading}</h2>
      <p>{C.placement(p.source, gradeLabel)}</p>
      {p.calendar && p.academicYearId ? <p className="small muted">{C.placementCalendar(p.calendar.profileId, p.calendar.versionNo, p.academicYearId)}</p> : null}
      {offer ? (
        <form
          className="stack"
          onSubmit={(e) => {
            e.preventDefault();
            if (grade) void onEnroll(grade);
          }}
        >
          <p className="small muted">{C.placementOwnerHint}</p>
          <fieldset className="stack" disabled={busy}>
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
          <div className="row">
            <button type="submit" className="btn btn-primary" disabled={busy || grade === null || (p.source === "v2_enrollment" && grade === p.gradeCode)}>
              {p.source === "v2_enrollment" ? C.enrollChange : C.enrollSubmit}
            </button>
          </div>
        </form>
      ) : !view.access.canEnroll && (p.source === "none" || p.source === "v1_level_mapping") ? (
        <p className="small muted">{C.placementReadOnly}</p>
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
  const status = run === null ? C.runNone : run.stage === "complete" ? C.runComplete : C.runProgress(run.activityIndex, plan.activityCount);
  const headingId = `pilot-plan-${plan.slot}`;
  return (
    <li className={f.plan} aria-labelledby={headingId} data-run={run === null ? "none" : run.stage === "complete" ? "complete" : "progress"}>
      <h3 id={headingId}>{plan.titleFr}</h3>
      <p className="small muted">{C.planMeta(GRADE_LABEL_FR[plan.gradeCode], pilotDayFr(plan.date), plan.activityCount)}</p>
      <p className={f.planSummary}>{plan.summaryFr}</p>
      <p className={f.planStatus}>
        <strong>{status}</strong>
      </p>
      <div className={`row ${f.planActions}`}>
        {canWrite ? (
          run?.stage === "complete" ? (
            <button type="button" className="btn btn-primary" disabled={busy} onClick={() => onChoose(run.key)}>
              <Icon name="refresh" />
              {C.replay}
              <span className="sr-only"> : {plan.titleFr}, avec {childName}</span>
            </button>
          ) : (
            <button type="button" className="btn btn-primary" disabled={busy} onClick={() => onChoose(null)}>
              <Icon name="sun" />
              {run === null ? C.start : C.resume}
              <span className="sr-only"> : {plan.titleFr}, avec {childName}</span>
            </button>
          )
        ) : (
          <button type="button" className="btn btn-secondary" disabled={busy} onClick={() => onChoose(null)}>
            <Icon name="book" />
            {C.view}
            <span className="sr-only"> : {plan.titleFr}</span>
          </button>
        )}
      </div>
    </li>
  );
}

function FollowUp({ session, headingRef, onClose }: { session: PilotSessionWire; headingRef: RefObject<HTMLHeadingElement | null>; onClose: () => void }) {
  const lesson = session.lesson.content;
  const count = lesson.activities.length;
  const s = session.snapshot;
  return (
    <section className={`card stack ${f.follow}`} aria-labelledby="pilot-follow-h">
      <h2 id="pilot-follow-h" tabIndex={-1} ref={headingRef}>
        {C.followHeading} : {lesson.titleFr}
      </h2>
      <p>{lesson.parentSummaryFr}</p>
      <p>
        <strong>{s === null ? C.followNotStarted : s.stage === "complete" ? C.runComplete : C.runProgress(s.activityIndex, count)}</strong>
      </p>
      <h3>{C.historyHeading}</h3>
      {session.history.length === 0 ? (
        <p className="muted">{C.historyEmpty}</p>
      ) : (
        <ul className="history">
          {session.history.map((h, i) => (
            <li key={`${h.startedAt}-${i}`}>
              <span>{C.historyEntry(pilotInstantFr(h.startedAt), h.completedAt ? pilotInstantFr(h.completedAt) : null, h.replay)}</span>
              <span className="small muted">{h.stage === "complete" ? C.runComplete : C.runProgress(h.activityIndex, count)}</span>
            </li>
          ))}
        </ul>
      )}
      <p className="small muted">{C.historyNote}</p>
      <div className="row">
        <button type="button" className="btn btn-secondary" onClick={onClose}>
          <Icon name="back" />
          {C.followClose}
        </button>
      </div>
    </section>
  );
}

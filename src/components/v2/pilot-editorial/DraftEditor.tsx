"use client";

/**
 * Concise JSON draft editor of the pilot (fixture only). Routing fields + the "teka-v2-pilot/1" descriptor as JSON.
 * « Importer la référence » loads the repository's fictional reference lesson of a grade (pinned against the fixture
 * media manifest; nothing is written). « Vérifier » runs every server check (nothing is written). « Créer le
 * brouillon » creates a new immutable version only if every check passes (the server re-runs them; SQL guards).
 */
import { useRouter } from "next/navigation";
import { useState } from "react";
import { IssueList, PilotBadges, type PilotBadgesView } from "./Badges";
import { pilotApi, refusalFr, type FieldIssue } from "./api";

export type DraftSeed = {
  lessonKey: string;
  expectedVersionNo: number;
  gradeCode: "PS" | "MS" | "GS";
  profileId: string;
  calendarVersionNo: number;
  assignmentDate: string;
  slot: number;
  sourceReleaseId: string;
  baseLessonVersionId: string;
  content: string;
  /** A correction keeps its route: routing fields are fixed. */
  correctionOf: string | null;
};

type Validation = { ok: boolean; issues: FieldIssue[]; badges: PilotBadgesView; nextVersionNo: number };
type Reference = {
  suggested: { lessonKey: string; gradeCode: "PS" | "MS" | "GS"; calendar: { profileId: string; versionNo: number }; assignmentDate: string; slot: number };
  content: unknown;
  pinning: { pinned: number; unpinned: string[]; index: string };
};

export function DraftEditor({ actor, seed }: { actor: string; seed: DraftSeed }) {
  const router = useRouter();
  const [f, setF] = useState(seed);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [issues, setIssues] = useState<FieldIssue[]>([]);
  const [badges, setBadges] = useState<PilotBadgesView | null>(null);
  const locked = f.correctionOf !== null;
  const set = <K extends keyof DraftSeed>(k: K, v: DraftSeed[K]) => setF((x) => ({ ...x, [k]: v }));

  function body(): unknown {
    let content: unknown;
    try {
      content = JSON.parse(f.content);
    } catch {
      setMessage("Le JSON du contenu est illisible.");
      setIssues([]);
      return null;
    }
    return {
      lessonKey: f.lessonKey.trim(),
      expectedVersionNo: f.expectedVersionNo,
      gradeCode: f.gradeCode,
      calendar: { profileId: f.profileId.trim(), versionNo: f.calendarVersionNo },
      assignmentDate: f.assignmentDate.trim(),
      slot: f.slot,
      sourceReleaseId: f.sourceReleaseId.trim() === "" ? null : f.sourceReleaseId.trim(),
      baseLessonVersionId: f.baseLessonVersionId.trim() === "" ? null : f.baseLessonVersionId.trim(),
      content,
    };
  }

  async function importReference() {
    setBusy(true);
    setMessage(null);
    const r = await pilotApi.get<Reference>(`/reference/${f.gradeCode}`, actor);
    setBusy(false);
    if (!r.ok) return setMessage(refusalFr(r));
    const s = r.data.suggested;
    setF((x) => ({
      ...x,
      lessonKey: s.lessonKey,
      gradeCode: s.gradeCode,
      profileId: s.calendar.profileId,
      calendarVersionNo: s.calendar.versionNo,
      assignmentDate: s.assignmentDate,
      slot: s.slot,
      content: JSON.stringify(r.data.content, null, 2),
    }));
    setMessage(
      r.data.pinning.unpinned.length === 0
        ? `Référence fictive importée : ${r.data.pinning.pinned} média(s) épinglé(s) sur le manifeste d’évaluation privée.`
        : `Référence importée, ${r.data.pinning.unpinned.length} média(s) absent(s) du manifeste (${r.data.pinning.index}) : le brouillon sera refusé tant qu’ils manquent.`,
    );
  }

  async function validate() {
    const b = body();
    if (!b) return;
    setBusy(true);
    const r = await pilotApi.post<Validation>("/validate", actor, b);
    setBusy(false);
    if (!r.ok) {
      setIssues(r.errors);
      return setMessage(refusalFr(r));
    }
    setIssues(r.data.issues);
    setBadges(r.data.badges);
    setMessage(r.data.ok ? "Tous les contrôles passent : le brouillon peut être créé." : `${r.data.issues.length} point(s) à corriger (version attendue : ${r.data.nextVersionNo}).`);
  }

  async function create() {
    const b = body();
    if (!b) return;
    setBusy(true);
    const r = await pilotApi.post<{ editionId: string }>("/editions", actor, b);
    setBusy(false);
    if (!r.ok) {
      setIssues(r.errors);
      return setMessage(refusalFr(r));
    }
    router.push(`/pedagogie/pilote/edition/${r.data.editionId}`);
  }

  return (
    <form className="card stack" onSubmit={(e) => e.preventDefault()} aria-labelledby="draft-h">
      <h2 id="draft-h">{locked ? `Correction : nouvelle version n°${f.expectedVersionNo}` : "Nouveau brouillon"}</h2>
      <p className="small muted">
        Contenu FICTIF de test uniquement. Une version créée est immuable ; une correction crée la version suivante sur le même itinéraire (niveau, calendrier, date,
        créneau).
      </p>
      <div className="row ed-form-row">
        <label className="field">
          Clé de leçon
          <input className="input" value={f.lessonKey} onChange={(e) => set("lessonKey", e.target.value)} readOnly={locked} required />
        </label>
        <label className="field field-narrow">
          Version attendue
          <input className="input" type="number" min={1} max={1000} value={f.expectedVersionNo} onChange={(e) => set("expectedVersionNo", Number(e.target.value))} />
        </label>
        <label className="field field-narrow">
          Niveau
          <select className="select" value={f.gradeCode} onChange={(e) => set("gradeCode", e.target.value as DraftSeed["gradeCode"])} disabled={locked}>
            <option value="PS">PS</option>
            <option value="MS">MS</option>
            <option value="GS">GS</option>
          </select>
        </label>
      </div>
      <div className="row ed-form-row">
        <label className="field">
          Calendrier
          <input className="input" value={f.profileId} onChange={(e) => set("profileId", e.target.value)} readOnly={locked} />
        </label>
        <label className="field field-narrow">
          Version du calendrier
          <input className="input" type="number" min={1} value={f.calendarVersionNo} onChange={(e) => set("calendarVersionNo", Number(e.target.value))} readOnly={locked} />
        </label>
        <label className="field">
          Date (septembre)
          <input className="input" type="date" value={f.assignmentDate} onChange={(e) => set("assignmentDate", e.target.value)} readOnly={locked} />
        </label>
        <label className="field field-narrow">
          Créneau
          <input className="input" type="number" min={1} max={4} value={f.slot} onChange={(e) => set("slot", Number(e.target.value))} readOnly={locked} />
        </label>
      </div>
      <div className="row ed-form-row">
        <label className="field">
          Version publiée source (facultatif)
          <input className="input" value={f.sourceReleaseId} onChange={(e) => set("sourceReleaseId", e.target.value)} placeholder="celle du calendrier" />
        </label>
        <label className="field">
          Leçon Phase 02 de base (uuid, facultatif)
          <input className="input" value={f.baseLessonVersionId} onChange={(e) => set("baseLessonVersionId", e.target.value)} />
        </label>
      </div>
      <label className="field">
        Contenu (JSON « teka-v2-pilot/1 », médias épinglés : mediaId, version, sha256)
        <textarea className="input mono" rows={18} spellCheck={false} value={f.content} onChange={(e) => set("content", e.target.value)} />
      </label>
      <p className="row">
        {!locked ? (
          <button type="button" className="btn btn-quiet" disabled={busy} onClick={() => void importReference()}>
            Importer la référence {f.gradeCode}
          </button>
        ) : null}
        <button type="button" className="btn btn-secondary" disabled={busy} onClick={() => void validate()}>
          Vérifier
        </button>
        <button type="button" className="btn btn-primary" disabled={busy} onClick={() => void create()}>
          Créer le brouillon
        </button>
      </p>
      <div role="status" aria-live="polite">
        {message ? <p className="small">{message}</p> : null}
        {badges ? <PilotBadges badges={badges} /> : null}
        <IssueList issues={issues} />
      </div>
    </form>
  );
}

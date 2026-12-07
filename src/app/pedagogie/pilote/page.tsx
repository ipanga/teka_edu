import type { Metadata } from "next";
import Link from "next/link";
import { EditorialShell, EdTitle } from "@/components/editorial/EditorialShell";
import { StaffAreaPage } from "@/components/shell/StaffAreaDenied";
import { DraftEditor, type DraftSeed } from "@/components/v2/pilot-editorial/DraftEditor";
import { withEditorialPage } from "@/server/pages/editorial";
import { listPilotEditions, pilotEditionView, pilotPageState, type PilotEditionStatus } from "@/server/v2/pilot/editorial";
import { PILOT_FIXTURE_CALENDAR_PROFILE_ID, PILOT_FIXTURE_DAY } from "@/shared/contracts/v2/pilot-transport";

export const metadata: Metadata = { title: "Pilote V2 · éditions fictives" };
export const dynamic = "force-dynamic";

const STATUS_FR: Record<PilotEditionStatus, string> = { draft: "Brouillon", published: "Publiée (évaluation privée)", withdrawn: "Retirée", superseded: "Remplacée" };

/**
 * TEKA-V2-P03 pilot editorial home (fixture only, docs/v2-phase03/EDITORIAL.md): the editions of the pilot and the JSON
 * draft editor. Access is the existing /pedagogie decision (withEditorialPage: MFA staff session, SQL class, SQL
 * editorial roles), then the pilot gate (V2 fixture + editorial fixture mode, the pilot toggle, teka_v2_pilot.staff_roles()).
 * `?depuis=<editionId>` prefills a correction: the next immutable version on the same route.
 */
export default async function PilotEditorialHome({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const sp = await searchParams;
  const from = typeof sp.depuis === "string" ? sp.depuis : null;
  const page = await withEditorialPage(async ({ tx, actor, scope }) => {
    const gate = await pilotPageState(tx, scope);
    if (gate.state !== "ok") return { gate, editions: [], truncated: false, from: null };
    const list = await listPilotEditions(tx, actor);
    return { gate, editions: list.editions, truncated: list.truncated, from: from ? await pilotEditionView(tx, actor, from) : null };
  });
  if (page.kind === "closed") return <StaffAreaPage area="pedagogie" />;
  const { gate, editions, truncated, from: base } = page.data;
  const crumbs = [{ href: "/pedagogie", label: "Paquets mensuels" }];

  if (gate.state !== "ok") {
    return (
      <EditorialShell roles={page.roles} actor={page.actor.userId} scope={page.scope} crumbs={crumbs}>
        <div className="page-head">
          <EdTitle>Pilote V2</EdTitle>
          <p className="lede">
            {gate.state === "unavailable"
              ? "Le pilote éditorial n’existe que sur une base de test jetable, en mode fixture."
              : gate.state === "off"
                ? "Le pilote éditorial est désactivé sur cette base."
                : "Votre rôle ne donne pas accès au pilote éditorial."}
          </p>
        </div>
      </EditorialShell>
    );
  }

  const seed: DraftSeed = base
    ? {
        lessonKey: base.edition.lessonKey,
        expectedVersionNo: base.nextVersionNo,
        gradeCode: base.edition.gradeCode as DraftSeed["gradeCode"],
        profileId: base.edition.calendar.profileId ?? "",
        calendarVersionNo: base.edition.calendar.versionNo ?? 1,
        assignmentDate: base.edition.assignmentDate,
        slot: base.edition.slot,
        sourceReleaseId: base.edition.sourceReleaseId,
        baseLessonVersionId: base.edition.baseLessonVersionId ?? "",
        content: JSON.stringify(base.content, null, 2),
        correctionOf: base.edition.id,
      }
    : {
        lessonKey: "",
        expectedVersionNo: 1,
        gradeCode: "PS",
        profileId: PILOT_FIXTURE_CALENDAR_PROFILE_ID,
        calendarVersionNo: 1,
        assignmentDate: PILOT_FIXTURE_DAY,
        slot: 1,
        sourceReleaseId: "",
        baseLessonVersionId: "",
        content: "",
        correctionOf: null,
      };

  return (
    <EditorialShell roles={page.roles} actor={page.actor.userId} scope={page.scope} crumbs={crumbs}>
      <div className="page-head">
        <p className="eyebrow">Pilote V2 · septembre · PS, MS, GS</p>
        <EdTitle>Éditions du pilote</EdTitle>
        <p className="lede">
          Tout est <strong>FICTIF</strong> : base de test jetable, évaluation privée seulement. Les médias listés dans le manifeste du pilote sont disponibles pour
          l’évaluation privée ; aucun n’est approuvé par une personne. Rien ici ne vaut publication en production.
        </p>
        <p className="small muted">Vos rôles pour le pilote : {gate.roles.join(", ")}.</p>
      </div>
      <section className="card stack" aria-labelledby="eds-h">
        <h2 id="eds-h">Éditions ({editions.length})</h2>
        {truncated ? <p role="status">Liste tronquée : seules les {editions.length} premières éditions sont affichées.</p> : null}
        {editions.length === 0 ? (
          <p className="small muted">Aucune édition.</p>
        ) : (
          <ul className="ed-list">
            {editions.map((e) => (
              <li key={e.id} className="ed-list-row">
                <Link href={`/pedagogie/pilote/edition/${e.id}`}>
                  <strong>{e.titleFr ?? e.lessonKey}</strong> · v{e.versionNo}
                </Link>{" "}
                <span className="small muted">
                  {e.gradeCode} · {e.assignmentDate} · créneau {e.slot} · {e.lessonKey}
                </span>{" "}
                <span className={`pill ${e.visible ? "pill-success" : "pill-muted"}`}>{STATUS_FR[e.status]}</span>
              </li>
            ))}
          </ul>
        )}
      </section>
      <DraftEditor key={seed.correctionOf ?? "new"} actor={page.actor.userId} seed={seed} />
    </EditorialShell>
  );
}

import type { Metadata } from "next";
import Link from "next/link";
import { EditorialShell, EdTitle } from "@/components/editorial/EditorialShell";
import { StaffAreaPage } from "@/components/shell/StaffAreaDenied";
import { IssueList, PilotBadges } from "@/components/v2/pilot-editorial/Badges";
import { PilotPreview } from "@/components/v2/pilot-editorial/Preview";
import { PublishPanel, WithdrawPanel } from "@/components/v2/pilot-editorial/ReviewPanel";
import { withEditorialPage } from "@/server/pages/editorial";
import { pilotEditionView, pilotPageState } from "@/server/v2/pilot/editorial";

export const metadata: Metadata = { title: "Pilote V2 · édition" };
export const dynamic = "force-dynamic";

const KIND_FR: Record<string, string> = { published: "Publiée", withdrawn: "Retirée", superseded: "Remplacée" };
const ROLE_FR: Record<string, string> = { editorial_owner: "responsable du contenu", pedagogical_admin: "administration pédagogique" };
const RESUME_FR: Record<string, string> = { resume_allowed: "reprise permise", closed: "séances closes" };

/**
 * One pilot edition: facts, validation badges (re-run on the stored content), text preview, audit journal, versions,
 * and the actions this adult's pilot roles allow (owner publication of a draft; withdrawal of the visible edition;
 * correction = a new immutable version). SQL decides every action again.
 */
export default async function PilotEditionPage({ params }: { params: Promise<{ editionId: string }> }) {
  const { editionId } = await params;
  const page = await withEditorialPage(async ({ tx, actor, scope }) => {
    const gate = await pilotPageState(tx, scope);
    return { gate, view: gate.state === "ok" ? await pilotEditionView(tx, actor, editionId) : null };
  });
  if (page.kind === "closed") return <StaffAreaPage area="pedagogie" />;
  const { gate, view } = page.data;
  const crumbs = [
    { href: "/pedagogie", label: "Paquets mensuels" },
    { href: "/pedagogie/pilote", label: "Pilote V2" },
  ];
  if (gate.state !== "ok" || !view) {
    return (
      <EditorialShell roles={page.roles} actor={page.actor.userId} scope={page.scope} crumbs={crumbs}>
        <div className="page-head">
          <EdTitle>Édition introuvable</EdTitle>
          <p className="lede">Cette édition n’existe pas, ou le pilote éditorial n’est pas ouvert pour vous sur cette base.</p>
        </div>
      </EditorialShell>
    );
  }
  const e = view.edition;
  const owner = gate.roles.includes("editorial_owner");
  return (
    <EditorialShell roles={page.roles} actor={page.actor.userId} scope={page.scope} crumbs={crumbs}>
      <div className="page-head">
        <p className="eyebrow">
          Pilote V2 · {e.gradeCode} · {e.assignmentDate} · créneau {e.slot} · FICTIF
        </p>
        <EdTitle>
          {e.titleFr ?? e.lessonKey} · version {e.versionNo}
        </EdTitle>
        <dl className="ed-facts-grid small">
          <dt>Statut</dt>
          <dd>{e.status === "draft" ? "Brouillon" : `${KIND_FR[e.status]}${e.visible ? " · visible (évaluation privée)" : ""}`}</dd>
          <dt>Clé</dt>
          <dd>
            <code>{e.lessonKey}</code>
          </dd>
          <dt>Empreinte</dt>
          <dd>
            <code>{e.contentSha256}</code>
          </dd>
          <dt>Calendrier</dt>
          <dd>
            {e.calendar.profileId ?? e.calendar.id} v{e.calendar.versionNo ?? "?"} · version source {e.sourceReleaseId}
          </dd>
          <dt>Origine</dt>
          <dd>
            {e.contentOrigin} · {e.templateRef} · {e.schemaRef}
          </dd>
          <dt>Édition visible de l’itinéraire</dt>
          <dd>{view.routeVisibleEditionId === null ? "aucune" : view.routeVisibleEditionId === e.id ? "celle-ci" : <Link href={`/pedagogie/pilote/edition/${view.routeVisibleEditionId}`}>une autre édition</Link>}</dd>
        </dl>
      </div>
      <section className="card stack" aria-labelledby="chk-h">
        <h2 id="chk-h">Contrôles automatiques</h2>
        <PilotBadges badges={view.check.badges} />
        <IssueList issues={view.check.issues} />
      </section>
      <PilotPreview content={view.content} />
      {e.status === "draft" ? (
        owner ? (
          <PublishPanel actor={page.actor.userId} editionId={e.id} contentSha256={e.contentSha256} routeVisibleEditionId={view.routeVisibleEditionId} checksPass={view.check.ok} />
        ) : (
          <p className="small muted">La publication revient à la personne responsable du contenu.</p>
        )
      ) : null}
      {e.visible ? <WithdrawPanel actor={page.actor.userId} editionId={e.id} contentSha256={e.contentSha256} /> : null}
      <p>
        <Link className="btn btn-secondary btn-sm" href={`/pedagogie/pilote?depuis=${e.id}`}>
          Corriger : préparer la version {view.nextVersionNo}
        </Link>
      </p>
      <section className="card stack" aria-labelledby="jr-h">
        <h2 id="jr-h">Journal</h2>
        {view.events.length === 0 ? (
          <p className="small muted">Aucun événement : brouillon.</p>
        ) : (
          <ol className="small ed-events">
            {view.events.map((x) => (
              <li key={x.seq}>
                {x.recordedAt} · <strong>{KIND_FR[x.kind] ?? x.kind}</strong> · {ROLE_FR[x.actorRole] ?? x.actorRole}
                {x.byMe ? " (vous)" : ""}
                {x.resumePolicy ? ` · ${RESUME_FR[x.resumePolicy] ?? x.resumePolicy}` : ""}
                {x.supersedesEditionId ? ` · remplace ${x.supersedesEditionId}` : ""}
                {x.reason ? ` · « ${x.reason} »` : ""}
              </li>
            ))}
          </ol>
        )}
      </section>
      <section className="card stack" aria-labelledby="vs-h">
        <h2 id="vs-h">Versions de {e.lessonKey}</h2>
        <ul className="ed-list">
          {view.versions.map((v) => (
            <li key={v.id} className="ed-list-row">
              {v.id === e.id ? <strong>v{v.versionNo} (cette page)</strong> : <Link href={`/pedagogie/pilote/edition/${v.id}`}>v{v.versionNo}</Link>} · {v.status}
              {v.visible ? " · visible" : ""}
            </li>
          ))}
        </ul>
      </section>
    </EditorialShell>
  );
}

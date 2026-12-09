import type { Metadata } from "next";
import Link from "next/link";
import { AvailabilityText, EditorialShell, EdTitle, Hash } from "@/components/editorial/EditorialShell";
import { ImportRevisionForm } from "@/components/editorial/ReviewForms";
import { ScopeNotice, ScopeTag } from "@/components/editorial/ScopeNotice";
import { guideOfCard, WorkflowGuide } from "@/components/editorial/WorkflowGuide";
import { StaffAreaPage } from "@/components/shell/StaffAreaDenied";
import { Icon } from "@/components/ui/Icon";
import { monthSlots, packageCards, packageView } from "@/server/editorial/views";
import { withEditorialPage } from "@/server/pages/editorial";
import { instantFr } from "@/shared/format-fr";
import { CLASS_LABEL_FR, classInTextFr } from "@/shared/class-labels";
import { DECISION_LABEL, monthFr, STATE_LABEL, VISIBILITY_LABEL } from "@/shared/i18n/editorial-fr";

export const metadata: Metadata = { title: "Paquet mensuel" };

const PACKAGE_ID = /^TK-PKG-[0-9]{4}-(0[1-9]|1[0-2])(-[A-Z0-9]+)*$/;

/** One monthly package: facts, revision history (newest first) and the import of a new immutable revision. */
export default async function PackagePage({ params }: { params: Promise<{ packageId: string }> }) {
  // Next has already decoded the segment: no second decode (a literal "%" would throw). The
  // identifier is validated only inside the authorised load, after the server-side gate.
  const { packageId } = await params;
  const page = await withEditorialPage(async ({ tx }) => {
    if (!PACKAGE_ID.test(packageId)) return null;
    const pkg = await packageView(tx, packageId);
    if (!pkg) return null;
    const slots = (await monthSlots(tx)).find((m) => m.month === pkg.month) ?? { month: pkg.month, PS: 0, GS: 0 };
    return { pkg, slots, cards: await packageCards(tx) };
  });
  if (page.kind === "closed") return <StaffAreaPage area="pedagogie" />;
  if (!page.data) {
    return (
      <EditorialShell roles={page.roles} actor={page.actor.userId} scope={page.scope}>
        <div className="page-head">
          <EdTitle>Paquet introuvable</EdTitle>
          <p className="lede">Ce paquet mensuel n’existe pas dans cet environnement.</p>
        </div>
        <p>
          <Link className="back-link" href="/pedagogie">
            <Icon name="back" />
            Paquets mensuels
          </Link>
        </p>
      </EditorialShell>
    );
  }
  const { pkg, slots, cards } = page.data;
  const latest = pkg.revisions[0] ?? null;
  const admin = page.roles.includes("pedagogical_admin");
  const expected = { PS: pkg.levels.includes("PS") ? slots.PS : 0, GS: pkg.levels.includes("GS") ? slots.GS : 0 };
  // Admin UX: the guided next step of this package's latest revision (presentation only; SQL decides).
  const card = cards.find((c) => c.packageId === pkg.packageId);
  const guide = card ? guideOfCard(card, page.roles) : null;
  const rev = latest ? `/pedagogie/revision/${latest.packageRevisionId}` : null;
  const stageLinks = {
    import: "#importer",
    review: rev ? `${rev}#par-date` : "#importer",
    qa: rev ? `${rev}#controles` : "#importer",
    prepare: rev ? `${rev}#circuit` : "#importer",
    decision: rev ? `${rev}#decision` : "#importer",
    publication: rev ? `${rev}#publication` : "#importer",
  };
  return (
    <EditorialShell roles={page.roles} actor={page.actor.userId} scope={page.scope} crumbs={[{ href: "/pedagogie", label: "Paquets mensuels" }]}>
      <div className="page-head">
        <p className="eyebrow">
          {pkg.contentOrigin === "fictional_fixture" ? <span className="tag tag-clay">FICTIF</span> : <ScopeTag scope={page.scope} />}
          Année {pkg.academicYear}
        </p>
        <EdTitle>Paquet de {monthFr(pkg.month)}</EdTitle>
        {cards.length > 1 ? (
          <nav className="ed-chips" aria-label="Autres mois">
            <ul>
              {cards.map((c) => (
                <li key={c.packageId}>
                  <Link href={`/pedagogie/paquet/${c.packageId}`} aria-current={c.packageId === pkg.packageId ? "page" : undefined}>
                    <span className="ed-cap">{monthFr(c.month)}</span>
                  </Link>
                </li>
              ))}
            </ul>
          </nav>
        ) : null}
        {pkg.contentOrigin === "canonical" ? <ScopeNotice scope={page.scope} /> : null}
        <dl className="kv-table ed-facts">
          <dt>Identifiant</dt>
          <dd>
            <code className="hash">{pkg.packageId}</code>
          </dd>
          <dt>Niveaux</dt>
          <dd>{pkg.levels.map((l) => CLASS_LABEL_FR[l]).join(" et ")}</dd>
          <dt>Créneaux éligibles</dt>
          <dd>
            {expected.PS} en {classInTextFr("PS")} · {expected.GS} en {classInTextFr("GS")} (projection scellée du calendrier)
          </dd>
          <dt>Révision du programme</dt>
          <dd>
            <code className="hash">{pkg.curriculumRevisionId}</code>
          </dd>
        </dl>
      </div>
      <div className="stack-lg">
        {guide ? <WorkflowGuide guide={guide} links={stageLinks} /> : null}
        <section className="card stack" aria-labelledby="revs-h">
          <h2 id="revs-h">Révisions ({pkg.revisions.length})</h2>
          {pkg.revisions.length === 0 ? (
            <div className="empty">
              <span className="empty-icon">
                <Icon name="book" />
              </span>
              <h3>Aucune révision importée</h3>
              <p>{admin ? "Importez le fichier JSON du paquet ci-dessous pour créer la révision n°1." : "L’administration pédagogique n’a pas encore importé de révision."}</p>
            </div>
          ) : (
            <ol className="ed-list" reversed>
              {pkg.revisions.map((r, i) => (
                <li key={r.packageRevisionId} className="ed-list-row">
                  <div className="stack">
                    <p className="row">
                      <Link href={`/pedagogie/revision/${r.packageRevisionId}`}>
                        <strong>Révision n°{r.revisionNo}</strong>
                      </Link>
                      {r.state ? <span className={`pill ${r.state === "published_local" ? "pill-ok" : "pill-warn"}`}>{STATE_LABEL[r.state]}</span> : null}
                      {i === 0 ? <span className="tag">Dernière</span> : <span className="tag tag-outline">Remplacée</span>}
                    </p>
                    <p className="small muted">
                      Importée le {instantFr(r.createdAt)} · {r.lessonCount} leçons
                      {r.decision ? ` · ${DECISION_LABEL[r.decision]} (${VISIBILITY_LABEL[r.visibility ?? "hidden"].toLowerCase()})` : ""} ·{" "}
                      <AvailabilityText available={r.availableNow} everPublished={r.everPublished} />
                    </p>
                    <p className="small">
                      Manifeste : <Hash value={r.manifestSha256} />
                    </p>
                  </div>
                </li>
              ))}
            </ol>
          )}
        </section>
        {admin ? (
          <section className="card stack" id="importer" aria-labelledby="import-h">
            <h2 id="import-h">Importer une nouvelle révision</h2>
            <ImportRevisionForm
              packageId={pkg.packageId}
              expectedLatestRevisionNo={latest?.revisionNo ?? 0}
              expected={expected}
              availableNow={pkg.revisions.reduce((s, r) => s + r.availableNow, 0)}
              latestState={latest?.state ?? null}
              scope={page.scope}
            />
          </section>
        ) : (
          <p className="small muted" id="importer">
            L’import d’une révision revient à l’administration pédagogique.
          </p>
        )}
      </div>
    </EditorialShell>
  );
}

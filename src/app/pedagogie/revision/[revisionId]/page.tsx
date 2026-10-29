import type { Metadata } from "next";
import Link from "next/link";
import { DecisionForm, PresentButton, RestoreForm, VisibilityForm, WithdrawForm } from "@/components/editorial/DecisionForms";
import { EditorialShell, EdTitle, Hash } from "@/components/editorial/EditorialShell";
import { FindingForm, GateForm, ResolveFindingForm, TransitionForm } from "@/components/editorial/ReviewForms";
import { StaffAreaPage } from "@/components/shell/StaffAreaDenied";
import { Icon } from "@/components/ui/Icon";
import { revisionView, type Gate, type Level, type RevisionView } from "@/server/editorial/views";
import { withEditorialPage } from "@/server/pages/editorial";
import { editorialOffers } from "@/shared/editorial-offers";
import { dayFr, instantFr } from "@/shared/format-fr";
import {
  CATEGORY_LABEL,
  DECISION_KIND_LABEL,
  DECISION_LABEL,
  GATE_LABEL,
  GATE_METHOD_LABEL,
  monthFr,
  OUTCOME_LABEL,
  PUBLICATION_KIND_LABEL,
  RESOLUTION_LABEL,
  ROLE_LABEL,
  SEVERITY_LABEL,
  STATE_FLOW,
  STATE_LABEL,
  VISIBILITY_LABEL,
} from "@/shared/i18n/editorial-fr";

export const metadata: Metadata = { title: "Révision d’un paquet" };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const GATES = ["technical", "pedagogical", "linguistic", "media"] as const;
const roleFr = (r: string) => ROLE_LABEL[r as keyof typeof ROLE_LABEL] ?? r;
const levelFr = (l: Level) => (l === "PS" ? "Petite section" : "Grande section");

/** The latest row of each gate (the one that counts), plus the full append-only history. */
function latestGates(gates: Gate[]): Record<(typeof GATES)[number], Gate | null> {
  const out = { technical: null, pedagogical: null, linguistic: null, media: null } as Record<(typeof GATES)[number], Gate | null>;
  for (const g of gates) out[g.gate] = g;
  return out;
}

function StateFlow({ state }: { state: RevisionView["state"] }) {
  const flow = state === "owner_rejected" ? (["draft", "in_review", "ready_for_owner", "owner_rejected"] as const) : STATE_FLOW;
  return (
    <ol className="steps-nav ed-flow" aria-label="Circuit de validation">
      {flow.map((s) => (
        <li key={s} aria-current={s === state ? "step" : undefined}>
          {STATE_LABEL[s]}
        </li>
      ))}
      <li className="ed-flow-prod">Production : autorisation séparée</li>
    </ol>
  );
}

export default async function RevisionPage({ params }: { params: Promise<{ revisionId: string }> }) {
  const { revisionId } = await params;
  const page = await withEditorialPage(async ({ tx, actor }) => (UUID.test(revisionId) ? revisionView(tx, revisionId, { userId: actor.userId, sessionId: actor.sessionId }) : null));
  if (page.kind === "closed") return <StaffAreaPage area="pedagogie" />;
  const v = page.data;
  if (!v) {
    return (
      <EditorialShell roles={page.roles} actor={page.actor.userId} crumbs={[{ href: "/pedagogie", label: "Paquets mensuels" }]}>
        <div className="page-head">
          <EdTitle>Révision introuvable</EdTitle>
          <p className="lede">Cette révision n’existe pas dans cet environnement.</p>
        </div>
      </EditorialShell>
    );
  }
  const fixture = v.contentOrigin === "fictional_fixture";
  const gates = latestGates(v.gates);
  const report = gates.technical?.report ?? null;
  const openFindings = v.findings.filter((f) => f.open);
  // What a safety withdrawal can act on: the lessons the current pointers still name (0019).
  const published = v.lessons.filter((l) => l.pointer && l.lastSafetyEvent !== "withdrawn");
  const withdrawn = v.lessons.filter((l) => l.lastSafetyEvent === "withdrawn");
  const presentationCurrent = !!v.presentation && v.presentation.summary.manifestSha256 === v.manifestSha256;
  const offers = editorialOffers({
    roles: page.roles,
    latest: v.latest,
    state: v.state,
    hasOpenFinding: openFindings.length > 0,
    decision: v.decision ? { decision: v.decision.decision, visibility: v.decision.visibility, madeVisible: v.decision.madeVisible } : null,
    publishedCount: published.length,
    withdrawnCount: withdrawn.length,
    presentationCurrent,
  });
  const staleHint = !!v.presentation && !!v.lastReviewEvidenceAt && v.lastReviewEvidenceAt > v.presentation.presentedAt;
  const later = v.revisions.filter((r) => r.revisionNo > v.revisionNo).sort((a, b) => b.revisionNo - a.revisionNo)[0];
  const opt = (l: { level: Level; date: string }) => ({ level: l.level, date: l.date, label: `${l.level} · ${dayFr(l.date)}` });
  const levels = v.package.levels;
  return (
    <EditorialShell
      roles={page.roles}
      actor={page.actor.userId}
      crumbs={[
        { href: "/pedagogie", label: "Paquets mensuels" },
        { href: `/pedagogie/paquet/${v.packageId}`, label: `Paquet de ${monthFr(v.package.month)}` },
      ]}
    >
      <div className="page-head">
        <p className="eyebrow">
          {fixture ? <span className="tag tag-clay">FICTIF</span> : null}
          Paquet {v.packageId}
        </p>
        <EdTitle>
          Révision n°{v.revisionNo} · {monthFr(v.package.month)}
        </EdTitle>
        <p className="row">
          {v.state ? <span className={`pill ${v.state === "published_local" ? "pill-ok" : "pill-warn"}`}>{STATE_LABEL[v.state]}</span> : null}
          {v.latest ? <span className="tag">Dernière révision</span> : <span className="tag tag-outline">Remplacée</span>}
          <span className="small muted">Importée le {instantFr(v.createdAt)}</span>
        </p>
        <p className="small">
          Manifeste exact de cette révision : <Hash value={v.manifestSha256} />
        </p>
        {!v.latest ? (
          <div className="notice notice-ochre" role="note">
            <Icon name="info" />
            <div className="notice-body">
              <p>
                Cette révision est remplacée{later ? ` par la révision n°${later.revisionNo}` : ""} : elle reste consultable et immuable. Le circuit continue sur la dernière révision ;
                aucune nouvelle séance ne démarre sur une révision remplacée, et les séances déjà commencées gardent leur leçon.
              </p>
              {later ? (
                <p>
                  <Link href={`/pedagogie/revision/${later.packageRevisionId}`}>Ouvrir la révision n°{later.revisionNo}</Link>
                </p>
              ) : null}
            </div>
          </div>
        ) : null}
        <nav className="subnav ed-subnav" aria-label="Sections de la révision">
          <a href="#circuit">Circuit</a>
          <a href="#couverture">Couverture</a>
          <a href="#lecons">Leçons</a>
          <a href="#controles">Contrôles</a>
          <a href="#remarques">Remarques</a>
          <a href="#illustrations">Illustrations</a>
          <a href="#decision">Décision</a>
          <a href="#publication">Publication</a>
        </nav>
      </div>

      <div className="stack-lg">
        {/* ------------------------------------------------------------------ circuit */}
        <section className="card stack" id="circuit" aria-labelledby="circuit-h">
          <h2 id="circuit-h">Circuit de validation</h2>
          <StateFlow state={v.state} />
          <ol className="ed-list">
            {v.workflow.map((e) => (
              <li key={`${e.to}:${e.recordedAt}`} className="ed-list-row">
                <p>
                  <strong>{STATE_LABEL[e.to]}</strong> <span className="small muted">· {roleFr(e.actorRole)} · {instantFr(e.recordedAt)}</span>
                </p>
                {e.note ? <p className="small ed-words">{e.note}</p> : null}
              </li>
            ))}
          </ol>
          {offers.transitions.length > 0 ? <TransitionForm revisionId={v.packageRevisionId} manifestSha256={v.manifestSha256} actions={offers.transitions} /> : null}
          {v.latest && v.state === "changes_requested" ? (
            <p className="small">Des corrections sont demandées : elles arrivent par une nouvelle révision importée (page du paquet). Les remarques restent liées à l’historique.</p>
          ) : null}
        </section>

        {/* --------------------------------------------------------------- coverage */}
        <section className="card stack" id="couverture" aria-labelledby="cov-h">
          <h2 id="cov-h">Couverture calculée par le serveur</h2>
          {report ? (
            <>
              <div className="stat-grid">
                {levels.map((l) => (
                  <div key={l} className="stat">
                    <span className="lab">{levelFr(l)}</span>
                    <span className="num">
                      {report.presentPerLevel[l] ?? 0} / {report.expectedPerLevel[l] ?? 0}
                    </span>
                    <span className="sub">leçons présentes / créneaux éligibles du mois</span>
                  </div>
                ))}
                <div className="stat">
                  <span className="lab">Contrôle technique</span>
                  <span className="num">{report.pass ? "Réussi" : "Échoué"}</span>
                  <span className="sub">calculé sur cette révision exacte</span>
                </div>
              </div>
              {report.missing.length > 0 ? <p className="small">Créneaux sans leçon : {report.missing.join(", ")}</p> : null}
              {report.lessonIssues.length > 0 ? (
                <ul className="list-dots small">
                  {report.lessonIssues.map((x) => (
                    <li key={x.lesson}>
                      {x.lesson} : {x.issues.join(", ")}
                    </li>
                  ))}
                </ul>
              ) : null}
              {report.hashIssues.length + report.assetIssues.length > 0 ? <p className="small">Empreintes ou illustrations en défaut : {[...report.hashIssues, ...report.assetIssues].join(", ")}</p> : null}
            </>
          ) : (
            <p className="small">Aucun rapport technique enregistré.</p>
          )}
        </section>

        {/* ----------------------------------------------------------------- lessons */}
        <section className="card stack" id="lecons" aria-labelledby="lessons-h">
          <h2 id="lessons-h">Leçons par date ({v.lessons.length})</h2>
          <p className="small muted">Chaque leçon s’ouvre en aperçu complet, en lecture seule : guide, activités, sécurité, matériel, compétences et illustrations.</p>
          <div className="grid-2">
            {levels.map((l) => (
              <div key={l} className="stack">
                <h3>{levelFr(l)}</h3>
                <ul className="ed-lessons">
                  {v.lessons
                    .filter((x) => x.level === l)
                    .map((x) => (
                      <li key={x.date}>
                        <Link href={`/pedagogie/revision/${v.packageRevisionId}/lecon/${x.level}/${x.date}`}>{dayFr(x.date)}</Link>
                        <span className="small muted ed-lesson-title">{x.title}</span>
                        {x.lastSafetyEvent === "withdrawn" ? (
                          <span className="pill pill-warn">Retirée</span>
                        ) : x.available ? (
                          <span className="pill pill-ok">Disponible</span>
                        ) : x.published ? (
                          <span className="pill pill-muted">Publiée, non disponible</span>
                        ) : (
                          <span className="pill pill-muted">Non publiée</span>
                        )}
                      </li>
                    ))}
                </ul>
              </div>
            ))}
          </div>
        </section>

        {/* ------------------------------------------------------------------- gates */}
        <section className="card stack" id="controles" aria-labelledby="gates-h">
          <h2 id="gates-h">Contrôles qualité</h2>
          <p className="small muted">
            Le contrôle technique est calculé par le serveur. Les trois autres sont des déclarations humaines attribuées, appuyées sur une preuve citée par son empreinte : ce ne sont
            pas des preuves logicielles de qualité pédagogique.
          </p>
          <ul className="ed-gates">
            {GATES.map((g) => {
              const x = gates[g];
              return (
                <li key={g} className="ed-gate">
                  <p className="row">
                    <strong>{GATE_LABEL[g]}</strong>
                    {x ? <span className={`pill ${x.outcome === "pass" ? "pill-ok" : "pill-warn"}`}>{OUTCOME_LABEL[x.outcome]}</span> : <span className="pill pill-muted">Non déclaré</span>}
                  </p>
                  {x ? (
                    <dl className="kv-table">
                      <dt>Méthode</dt>
                      <dd>{GATE_METHOD_LABEL[x.method]}</dd>
                      <dt>Par</dt>
                      <dd>
                        {roleFr(x.actorRole)} · {instantFr(x.recordedAt)}
                      </dd>
                      <dt>Preuve</dt>
                      <dd>
                        <span className="ed-words">{x.evidenceReference}</span>
                        <br />
                        <Hash value={x.evidenceSha256} />
                      </dd>
                      <dt>Déclaration</dt>
                      <dd className="ed-words">{x.declaration}</dd>
                    </dl>
                  ) : null}
                </li>
              );
            })}
          </ul>
          {v.gates.length > 4 || v.gates.some((g, i) => v.gates.findIndex((y) => y.gate === g.gate) !== i) ? (
            <details className="disclosure">
              <summary>
                Historique complet des contrôles ({v.gates.length})
                <Icon name="down" />
              </summary>
              <ol className="ed-list disclosure-body">
                {v.gates.map((g, i) => (
                  <li key={`${g.gate}:${g.recordedAt}:${i}`} className="ed-list-row small">
                    {GATE_LABEL[g.gate]} · {OUTCOME_LABEL[g.outcome]} · {GATE_METHOD_LABEL[g.method]} · {roleFr(g.actorRole)} · {instantFr(g.recordedAt)}
                  </li>
                ))}
              </ol>
            </details>
          ) : null}
          {offers.declareGate ? (
            <details className="disclosure">
              <summary>
                Déclarer un contrôle humain
                <Icon name="down" />
              </summary>
              <div className="disclosure-body">
                <GateForm revisionId={v.packageRevisionId} manifestSha256={v.manifestSha256} fixture={fixture} />
              </div>
            </details>
          ) : null}
        </section>

        {/* ---------------------------------------------------------------- findings */}
        <section className="card stack" id="remarques" aria-labelledby="find-h">
          <h2 id="find-h">
            Remarques et demandes de corrections ({openFindings.length} ouverte{openFindings.length > 1 ? "s" : ""} sur {v.findings.length})
          </h2>
          <p className="small muted">Une remarque reste ouverte pour toutes les révisions suivantes du paquet jusqu’à son traitement explicite.</p>
          {v.findings.length === 0 ? (
            <p className="small">Aucune remarque enregistrée sur cette révision ni sur les précédentes.</p>
          ) : (
            <ol className="ed-list">
              {v.findings.map((f) => (
                <li key={f.findingId} className="ed-list-row stack">
                  <p className="row">
                    <span className={`pill ${f.severity === "blocking" ? "pill-warn" : "pill-muted"}`}>{SEVERITY_LABEL[f.severity]}</span>
                    <span className="tag tag-outline">{CATEGORY_LABEL[f.category as keyof typeof CATEGORY_LABEL] ?? f.category}</span>
                    {f.open ? <span className="tag tag-ochre">Ouverte</span> : <span className="tag">Traitée</span>}
                    {f.carried ? <span className="small muted">Révision n°{f.revisionNo} (antérieure)</span> : null}
                  </p>
                  <p className="small muted">
                    {f.level && f.date ? `${f.level} · ${dayFr(f.date)}${f.activityIndex ? ` · activité ${f.activityIndex}` : ""} · ` : "Tout le paquet · "}
                    {roleFr(f.actorRole)} · {instantFr(f.recordedAt)}
                  </p>
                  <p className="ed-words">{f.body}</p>
                  {f.resolution ? (
                    <p className="small">
                      <strong>{RESOLUTION_LABEL[f.resolution]}</strong> par {roleFr(f.resolutionRole ?? "")}
                      {f.resolvedInPackageRevisionId ? ` (révision n°${v.revisions.find((r) => r.packageRevisionId === f.resolvedInPackageRevisionId)?.revisionNo ?? "?"})` : ""} :{" "}
                      <span className="ed-words">{f.resolutionNote}</span>
                    </p>
                  ) : null}
                  {f.open && f.resolution === null && offers.resolveFinding ? (
                    <ResolveFindingForm
                      findingId={f.findingId}
                      superseded={v.revisions.some((r) => r.revisionNo > f.revisionNo)}
                      laterRevisions={v.revisions.filter((r) => r.revisionNo > f.revisionNo).map((r) => ({ id: r.packageRevisionId, no: r.revisionNo }))}
                    />
                  ) : null}
                </li>
              ))}
            </ol>
          )}
          {offers.recordFinding ? (
            <details className="disclosure">
              <summary>
                Enregistrer une remarque
                <Icon name="down" />
              </summary>
              <div className="disclosure-body">
                <FindingForm revisionId={v.packageRevisionId} manifestSha256={v.manifestSha256} lessons={v.lessons.map((l) => ({ ...opt(l), activities: l.activityCount }))} />
              </div>
            </details>
          ) : null}
        </section>

        {/* ----------------------------------------------------------- illustrations */}
        <section className="card stack" id="illustrations" aria-labelledby="ill-h">
          <h2 id="ill-h">Illustrations et provenance ({v.assets.length})</h2>
          {v.assets.length === 0 ? (
            <p className="small">Cette révision n’a pas d’illustration.</p>
          ) : (
            <ul className="ed-assets">
              {v.assets.map((a) => (
                <li key={a.descriptorSha256} className="ed-asset">
                  <figure className="ed-asset-fig">
                    <img src={`/api/v1/editorial/media/${a.mediaSha256}`} alt={a.altFr} width={a.width} height={a.height} loading="lazy" decoding="async" />
                  </figure>
                  <dl className="kv-table">
                    <dt>Texte alternatif</dt>
                    <dd className="ed-words">{a.altFr}</dd>
                    <dt>Provenance</dt>
                    <dd>
                      {a.provenanceKind === "codex_generated" ? "Création originale de Codex" : "Sous licence"} : <span className="ed-words">{a.provenanceReference}</span>
                    </dd>
                    <dt>Licence</dt>
                    <dd>{a.licence ?? "—"}</dd>
                    <dt>Format</dt>
                    <dd>
                      {a.mediaType} · {a.width} × {a.height} px · {Math.ceil(a.byteSize / 1024)} Kio
                    </dd>
                    <dt>Octets (SHA-256)</dt>
                    <dd>
                      <Hash value={a.mediaSha256} />
                    </dd>
                    <dt>Descripteur</dt>
                    <dd>
                      <Hash value={a.descriptorSha256} />
                    </dd>
                  </dl>
                </li>
              ))}
            </ul>
          )}
        </section>

        {/* ---------------------------------------------------------------- decision */}
        <section className="card stack" id="decision" aria-labelledby="dec-h">
          <h2 id="dec-h">Décision</h2>
          {v.decision ? (
            <div className="stack">
              <p className="row">
                <strong>{DECISION_LABEL[v.decision.decision]}</strong>
                <span className="tag tag-clay">{DECISION_KIND_LABEL[v.decision.decisionKind]}</span>
              </p>
              <dl className="kv-table">
                <dt>Mots enregistrés</dt>
                <dd className="ed-words">{v.decision.ownerWords}</dd>
                <dt>Visibilité initiale</dt>
                <dd>{VISIBILITY_LABEL[v.decision.visibility]}</dd>
                {v.decision.acceptedScope ? (
                  <>
                    <dt>Leçons acceptées</dt>
                    <dd>{v.decision.acceptedScope.map((s) => `${s.level} ${dayFr(s.date)}`).join(", ")}</dd>
                  </>
                ) : null}
                <dt>Décidée</dt>
                <dd>{v.decision.decidedAt ? instantFr(v.decision.decidedAt) : dayFr(v.decision.decidedOn)} · avec confirmation d’identité récente</dd>
                <dt>Manifeste lié</dt>
                <dd>
                  <Hash value={v.decision.boundManifestSha256 ?? v.manifestSha256} />
                </dd>
                {v.decision.visibilityChange ? (
                  <>
                    <dt>Rendue visible</dt>
                    <dd>
                      {instantFr(v.decision.visibilityChange.recordedAt)} : <span className="ed-words">{v.decision.visibilityChange.ownerWords}</span>
                    </dd>
                  </>
                ) : null}
              </dl>
              <p className="small muted">Exécution en production : NON autorisée par cet enregistrement.</p>
            </div>
          ) : page.roles.includes("editorial_owner") ? (
            <div className="stack">
              {v.presentation && presentationCurrent ? <PresentationView v={v} /> : null}
              {offers.present ? <PresentButton revisionId={v.packageRevisionId} manifestSha256={v.manifestSha256} again={!!v.presentation} /> : null}
              {offers.decide && v.presentation ? (
                <DecisionForm
                  presentationId={v.presentation.presentationId}
                  manifestSha256={v.manifestSha256}
                  revisionNo={v.revisionNo}
                  fixture={fixture}
                  lessons={v.lessons.map(opt)}
                  staleHint={staleHint}
                />
              ) : null}
              {!offers.present ? <p className="small">La décision n’est possible que sur la dernière révision, une fois marquée « prête pour la décision ».</p> : null}
            </div>
          ) : (
            <p>Décision finale : réservée à la personne responsable du contenu. L’administration pédagogique ne peut pas l’enregistrer.</p>
          )}
          {offers.makeVisible ? (
            <details className="disclosure">
              <summary>
                Rendre cette acceptation visible aux familles
                <Icon name="down" />
              </summary>
              <div className="disclosure-body">
                <VisibilityForm revisionId={v.packageRevisionId} manifestSha256={v.manifestSha256} fixture={fixture} />
              </div>
            </details>
          ) : null}
        </section>

        {/* ------------------------------------------------------------- publication */}
        <section className="card stack" id="publication" aria-labelledby="pub-h">
          <h2 id="pub-h">Publication locale et sécurité</h2>
          <p className="small">
            <strong>{v.lessons.filter((l) => l.available).length} leçon(s) disponible(s) maintenant pour de nouvelles séances.</strong> Historique de cette révision :{" "}
            {v.lessons.filter((l) => l.published).length} leçon(s) publiée(s) au moins une fois, dont {withdrawn.length} retirée(s) par sécurité
            {v.latest ? "" : " ; une révision plus récente existe, donc aucune de ses leçons ne démarre de nouvelle séance"}.
          </p>
          {offers.withdraw ? (
            <details className="disclosure">
              <summary>
                Retrait de sécurité
                <Icon name="down" />
              </summary>
              <div className="disclosure-body">
                <WithdrawForm revisionId={v.packageRevisionId} manifestSha256={v.manifestSha256} published={published.map(opt)} />
              </div>
            </details>
          ) : null}
          {offers.restore ? (
            <details className="disclosure">
              <summary>
                Rétablir des leçons retirées
                <Icon name="down" />
              </summary>
              <div className="disclosure-body">
                <RestoreForm revisionId={v.packageRevisionId} manifestSha256={v.manifestSha256} withdrawn={withdrawn.map(opt)} />
              </div>
            </details>
          ) : null}
          {v.publications.length > 0 ? (
            <details className="disclosure">
              <summary>
                Historique de publication ({v.publications.length})
                <Icon name="down" />
              </summary>
              <ol className="ed-list disclosure-body">
                {v.publications.map((p, i) => (
                  <li key={`${p.operationId}:${p.level}:${p.date}:${i}`} className="ed-list-row small">
                    {PUBLICATION_KIND_LABEL[p.kind]} · {p.level} {dayFr(p.date)} · {roleFr(p.actorRole)} · {instantFr(p.recordedAt)}
                    {p.reason ? (
                      <>
                        {" "}
                        · raison : <span className="ed-words">{p.reason}</span>
                      </>
                    ) : null}
                  </li>
                ))}
              </ol>
            </details>
          ) : null}
        </section>
      </div>
    </EditorialShell>
  );
}

/** EXACTLY what the decision will be bound to: the presentation SQL computed and stored for this owner and session. */
function PresentationView({ v }: { v: RevisionView }) {
  const p = v.presentation!;
  const s = p.summary;
  return (
    <section className="card card-ochre stack" aria-labelledby="pres-h">
      <h3 id="pres-h">Dossier présenté pour décision</h3>
      <p className="small">
        Présenté le {instantFr(p.presentedAt)} dans cette session. Votre décision sera liée par le serveur à ce dossier exact ; un élément ajouté depuis rend la présentation dépassée.
      </p>
      <dl className="kv-table">
        <dt>Paquet</dt>
        <dd>
          {s.packageId} · révision n°{s.revisionNo} · {monthFr(s.month)}
          {s.fixture ? " · FICTIF" : ""}
        </dd>
        <dt>Leçons</dt>
        <dd>
          {s.lessonCount} au total ·{" "}
          {Object.entries(s.datesPerLevel)
            .map(([l, d]) => `${l} : ${d?.length ?? 0}`)
            .join(" · ")}
        </dd>
        <dt>Contrôles</dt>
        <dd>
          {s.gates.map((g) => `${GATE_LABEL[g.gate as keyof typeof GATE_LABEL] ?? g.gate} ${g.outcome === "pass" ? "réussi" : "échoué"} (${g.method === "computed" ? "calculé" : "déclaré"})`).join(" · ")}
        </dd>
        <dt>Remarques</dt>
        <dd>
          {s.findings.total} au total · {s.findings.open} ouverte(s) dont {s.findings.openBlocking} bloquante(s) · {s.findings.fromEarlierRevisions} issue(s) de révisions antérieures
        </dd>
        <dt>Illustrations</dt>
        <dd>{s.assets.length === 0 ? "aucune" : s.assets.map((a) => a.altFr).join(" · ")}</dd>
        <dt>Manifeste</dt>
        <dd>
          <Hash value={s.manifestSha256} />
        </dd>
        <dt>Dossier de revue</dt>
        <dd>
          <Hash value={s.reviewEvidenceSha256} />
        </dd>
        <dt>Présentation</dt>
        <dd>
          <Hash value={p.summarySha256} />
        </dd>
      </dl>
      <p className="small muted">Vous n’avez rien à recopier : ces empreintes sont liées par le système, pas par votre texte.</p>
    </section>
  );
}

import { randomUUID } from "node:crypto";
import type { Metadata } from "next";
import Link from "next/link";
import { AdminShell, SaTitle } from "@/components/admin/AdminShell";
import { fmtDateTime, shortRef } from "@/components/admin/format";
import { StaffAreaPage } from "@/components/shell/StaffAreaDenied";
import { adminSecurityConfigured, auditPage, parseAuditFilters, type AuditEventView } from "@/server/admin/security";
import { withAdminPage } from "@/server/pages/admin";

export const metadata: Metadata = { title: "Superadministration · journal d’audit" };
export const dynamic = "force-dynamic";

const OUTCOME_FR: Record<AuditEventView["outcome"], string> = { success: "Réussi", denied: "Refusé", failure: "Échec" };
const ACTOR_FR: Record<AuditEventView["actorType"], string> = { adult: "Adulte", operator: "Opérateur", system: "Système" };
const PAGE = 50;

/** Page parameters accepted here (French) -> the security API's filter names; anything else is ignored. */
function filterQuery(sp: Record<string, string | string[] | undefined>): URLSearchParams {
  const q = new URLSearchParams();
  const one = (k: string) => { const v = sp[k]; return typeof v === "string" ? v : null; };
  const avant = one("avant");
  const action = one("action");
  const resultat = one("resultat");
  if (avant) q.set("before", avant);
  if (action) q.set("action", action);
  if (resultat) q.set("outcome", resultat);
  q.set("limit", String(PAGE));
  return q;
}

/** Metadata is shown by its keys only (values may name targets of other areas); the SQL read already excludes secrets. */
const metaKeys = (m: unknown) => (m && typeof m === "object" && !Array.isArray(m) ? Object.keys(m).sort().join(", ") : "");

/**
 * Module 9: restricted audit records, read by the SECURITY stream's public.teka_admin_audit_page (migration 0029):
 * superadmin + MFA session, keyset pages (50 here, the API allows at most 100), newest first; each read is itself
 * audited by SQL. Filters: action prefix and outcome. Adults appear by an 8-character reference, never by e-mail.
 */
export default async function AdminAudit({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const sp = await searchParams;
  const parsed = parseAuditFilters(filterQuery(sp));
  const page = await withAdminPage(async ({ tx }) => {
    if (!adminSecurityConfigured()) return { kind: "unconfigured" } as const;
    if (!parsed.ok) return { kind: "invalid" } as const;
    return { kind: "read", r: await auditPage(tx, parsed.filters, randomUUID()) } as const;
  });
  if (page.kind === "closed") return <StaffAreaPage area="admin" />;
  const d = page.data;
  const events = d.kind === "read" && d.r.status === "ok" ? (d.r.events ?? []) : [];
  const next = d.kind === "read" ? (d.r.nextBefore ?? null) : null;
  const f = parsed.ok ? parsed.filters : null;
  const nextHref = (() => {
    if (!next) return null;
    const q = new URLSearchParams({ avant: next });
    if (f?.actionPrefix) q.set("action", f.actionPrefix);
    if (f?.outcome) q.set("resultat", f.outcome);
    return `/admin/journal?${q.toString()}`;
  })();
  return (
    <AdminShell current="journal">
      <SaTitle lede="Journal d’audit restreint : qui a fait quelle opération sensible, quand, avec quel résultat. Chaque consultation est elle-même inscrite au journal.">
        Journal d’audit
      </SaTitle>
      <div className="stack-lg">
        <form className="card row sa-filters" method="get" action="/admin/journal">
          <div className="field">
            <label className="label" htmlFor="j-action">
              Action (début du nom)
            </label>
            <input id="j-action" name="action" className="input" defaultValue={f?.actionPrefix ?? ""} placeholder="superadmin." pattern="[a-z][a-z_.]{0,79}" />
          </div>
          <div className="field">
            <label className="label" htmlFor="j-res">
              Résultat
            </label>
            <select id="j-res" name="resultat" className="select" defaultValue={f?.outcome ?? ""}>
              <option value="">Tous</option>
              <option value="success">Réussi</option>
              <option value="denied">Refusé</option>
              <option value="failure">Échec</option>
            </select>
          </div>
          <button type="submit" className="btn">
            Filtrer
          </button>
        </form>
        {d.kind === "unconfigured" ? <p className="notice notice-ochre">Le volet sécurité n’est pas configuré sur cette instance : aucune donnée n’est lue.</p> : null}
        {d.kind === "invalid" ? <p className="notice notice-danger">Filtre invalide. Rien n’a été lu.</p> : null}
        {d.kind === "read" && d.r.status !== "ok" ? <p className="notice notice-danger">Lecture refusée par la base ({d.r.status}). Rien n’est affiché.</p> : null}
        {d.kind === "read" && d.r.status === "ok" ? (
          <section className="card stack" aria-labelledby="audit-h">
            <h2 id="audit-h">Événements ({events.length} sur cette page, du plus récent au plus ancien)</h2>
            <div className="table-wrap" role="region" aria-labelledby="audit-h" tabIndex={0}>
              <table className="data-table sa-wide">
                <thead>
                  <tr>
                    <th scope="col">Date</th>
                    <th scope="col">Action</th>
                    <th scope="col">Résultat</th>
                    <th scope="col">Auteur</th>
                    <th scope="col">Cible</th>
                    <th scope="col">Motif / détails</th>
                  </tr>
                </thead>
                <tbody>
                  {events.map((e) => (
                    <tr key={e.id}>
                      <td>{fmtDateTime(e.occurredAt)}</td>
                      <td>
                        <code>{e.action}</code>
                      </td>
                      <td>{OUTCOME_FR[e.outcome]}</td>
                      <td>
                        {ACTOR_FR[e.actorType]}
                        {e.actorUserId ? (
                          <>
                            {" "}
                            <code className="hash">{shortRef(e.actorUserId)}</code>
                          </>
                        ) : null}
                        {e.actorLabel && e.actorType !== "adult" ? ` · ${e.actorLabel}` : ""}
                      </td>
                      <td>{e.targetType ? `${e.targetType}${e.targetId ? ` · ${e.targetId.length > 40 ? shortRef(e.targetId) : e.targetId}` : ""}` : "—"}</td>
                      <td>
                        {e.reason ?? ""}
                        {metaKeys(e.metadata) ? <span className="hint"> ({metaKeys(e.metadata)})</span> : null}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {/* TEKA-V2-P07D: same pager as « Foyers » and « Médias » (a 44 px button in a labelled navigation). */}
            <nav className="sa-pager" aria-label="Pages du journal">
              {nextHref ? (
                <Link className="btn btn-secondary" href={nextHref}>
                  Page suivante (plus anciens)
                </Link>
              ) : (
                <p className="hint">Fin du journal pour ces filtres.</p>
              )}
            </nav>
          </section>
        ) : null}
      </div>
    </AdminShell>
  );
}

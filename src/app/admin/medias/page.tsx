import type { Metadata } from "next";
import Link from "next/link";
import { AdminShell, SaTitle } from "@/components/admin/AdminShell";
import { BLOCKER_FR, DECISION_FR, RIGHTS_FR } from "@/components/admin/labels";
import { StaffAreaPage } from "@/components/shell/StaffAreaDenied";
import { filterMedia, parseMediaFilters, SERIES_LABEL, adminMediaInventory, type MediaFilters } from "@/server/admin/media";
import { adminMediaReviews } from "@/server/admin/service";
import { withAdminPage } from "@/server/pages/admin";

export const metadata: Metadata = { title: "Superadministration · médias et droits" };
export const dynamic = "force-dynamic";

function query(f: MediaFilters, page: number): string {
  const q = new URLSearchParams();
  if (f.kind) q.set("type", f.kind);
  if (f.series) q.set("serie", f.series);
  if (f.review) q.set("revue", f.review);
  if (f.rights) q.set("droits", f.rights);
  if (f.q) q.set("q", f.q);
  if (page > 1) q.set("page", String(page));
  const s = q.toString();
  return s ? `/admin/medias?${s}` : "/admin/medias";
}

/** Module 6: media inventory, provenance, review and rights status; the review form is on /admin/medias/revue. */
export default async function AdminMedia({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const f = parseMediaFilters(await searchParams);
  const page = await withAdminPage(({ tx }) => adminMediaReviews(tx));
  if (page.kind === "closed") return <StaffAreaPage area="admin" />;
  const inv = await adminMediaInventory(page.data);
  return (
    <AdminShell current="medias">
      <SaTitle lede="Médias servis par ce serveur, leur provenance, la dernière décision de revue et l’état des pièces de droits. Aucun média n’est diffusable en production depuis cette console : la validation des droits (G4) appartient à la personne propriétaire.">
        Médias, provenance et droits
      </SaTitle>
      {!inv.ok ? (
        <p className="notice notice-ochre">Le magasin de médias de ce serveur est indisponible (non configuré ou illisible).</p>
      ) : (
        <div className="stack-lg">
          <section className="card stack" aria-labelledby="flt-h">
            <h2 id="flt-h">Filtrer</h2>
            <form className="sa-filters" method="get" action="/admin/medias">
              <div className="field">
                <label className="label" htmlFor="f-type">Type</label>
                <select id="f-type" name="type" className="select" defaultValue={f.kind ?? ""}>
                  <option value="">Tous</option>
                  <option value="illustration">Illustrations</option>
                  <option value="audio">Audio</option>
                </select>
              </div>
              <div className="field">
                <label className="label" htmlFor="f-serie">Série</label>
                <select id="f-serie" name="serie" className="select" defaultValue={f.series ?? ""}>
                  <option value="">Toutes</option>
                  {Object.entries(SERIES_LABEL).map(([k, v]) => (
                    <option key={k} value={k}>{v}</option>
                  ))}
                </select>
              </div>
              <div className="field">
                <label className="label" htmlFor="f-revue">Revue</label>
                <select id="f-revue" name="revue" className="select" defaultValue={f.review ?? ""}>
                  <option value="">Toutes</option>
                  <option value="none">Jamais relu</option>
                  {Object.entries(DECISION_FR).map(([k, v]) => (
                    <option key={k} value={k}>{v}</option>
                  ))}
                </select>
              </div>
              <div className="field">
                <label className="label" htmlFor="f-droits">Droits</label>
                <select id="f-droits" name="droits" className="select" defaultValue={f.rights ?? ""}>
                  <option value="">Tous</option>
                  {Object.entries(RIGHTS_FR).map(([k, v]) => (
                    <option key={k} value={k}>{v}</option>
                  ))}
                </select>
              </div>
              <div className="field">
                <label className="label" htmlFor="f-q">Identifiant contient</label>
                <input id="f-q" name="q" className="input" defaultValue={f.q ?? ""} maxLength={48} pattern="[A-Za-z0-9\-]{1,48}" />
              </div>
              <button type="submit" className="btn btn-secondary">Appliquer</button>
            </form>
          </section>
          <MediaTable inv={inv} f={f} />
        </div>
      )}
    </AdminShell>
  );
}

function MediaTable({ inv, f }: { inv: Extract<Awaited<ReturnType<typeof adminMediaInventory>>, { ok: true }>; f: MediaFilters }) {
  const view = filterMedia(inv.assets, f);
  return (
    <section className="card stack" aria-labelledby="med-h">
      <h2 id="med-h">
        {view.total} média(s) · page {view.page} sur {view.pages}
      </h2>
      <p className="muted">{inv.manifests.length} manifeste(s) chargés. Production : non diffusable pour tous les médias ci-dessous (motifs indiqués).</p>
      <div className="table-wrap" role="region" aria-labelledby="med-h" tabIndex={0}>
        <table className="data-table">
          <thead>
            <tr>
              <th scope="col">Média</th>
              <th scope="col">Provenance</th>
              <th scope="col">Description</th>
              <th scope="col">Revue · droits</th>
              <th scope="col">Production</th>
              <th scope="col">Action</th>
            </tr>
          </thead>
          <tbody>
            {view.rows.map((a) => (
              <tr key={`${a.mediaId}@${a.version}#${a.sha256}`}>
                <td>
                  {a.mediaId} · v{a.version}
                  <br />
                  <span className="muted">{a.kind === "audio" ? "Audio" : "Illustration"} · {Math.round(a.bytes / 1024)} Kio</span>
                </td>
                <td>
                  {SERIES_LABEL[a.series]}
                  <br />
                  <span className="muted">{a.manifests.length} manifeste(s) · évaluation locale</span>
                  {a.synthetic ? (
                    <>
                      <br />
                      <span className="tag sa-bad">Substitut synthétique</span>
                    </>
                  ) : null}
                </td>
                <td>{a.label}</td>
                <td>
                  {a.review ? DECISION_FR[a.review.decision] : "Jamais relu"}
                  <br />
                  <span className="muted">{RIGHTS_FR[a.review?.rights ?? "unknown"]}</span>
                </td>
                <td>
                  <span className="tag sa-bad">Non diffusable</span>
                  <ul className="sa-blockers" aria-label="Motifs">
                    {a.blockers.map((b) => (
                      <li key={b} className="tag sa-warn">{BLOCKER_FR[b]}</li>
                    ))}
                  </ul>
                </td>
                <td>
                  <Link className="btn btn-secondary btn-sm" href={`/admin/medias/revue?id=${encodeURIComponent(a.mediaId)}&v=${a.version}&sha=${a.sha256}`}>Revoir et consigner</Link>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <nav className="sa-pager" aria-label="Pages des médias">
        {view.page > 1 ? <Link className="btn btn-quiet" href={query(f, view.page - 1)}>Page précédente</Link> : null}
        {view.page < view.pages ? (
          <Link className="btn btn-secondary" href={query(f, view.page + 1)}>
            Page suivante
          </Link>
        ) : null}
      </nav>
    </section>
  );
}

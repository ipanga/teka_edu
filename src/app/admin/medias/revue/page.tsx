import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { AdminShell, SaTitle } from "@/components/admin/AdminShell";
import { fmtDateTime } from "@/components/admin/format";
import { BLOCKER_FR, DECISION_FR, RIGHTS_FR } from "@/components/admin/labels";
import { MediaReviewForm } from "@/components/admin/MediaReviewForm";
import { StaffAreaPage } from "@/components/shell/StaffAreaDenied";
import { adminMediaInventory, SERIES_LABEL } from "@/server/admin/media";
import { adminMediaReviews } from "@/server/admin/service";
import { withAdminPage } from "@/server/pages/admin";

export const metadata: Metadata = { title: "Superadministration · revue d’un média" };
export const dynamic = "force-dynamic";

/** Module 6 (management): one exact media version, its preview, its latest decision and the review form. */
export default async function AdminMediaReview({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const sp = await searchParams;
  const page = await withAdminPage(({ tx }) => adminMediaReviews(tx));
  if (page.kind === "closed") return <StaffAreaPage area="admin" />;
  const id = typeof sp.id === "string" ? sp.id : "";
  const v = Number(typeof sp.v === "string" ? sp.v : "");
  const sha = typeof sp.sha === "string" ? sp.sha : "";
  const inv = await adminMediaInventory(page.data);
  const a = inv.ok ? inv.assets.find((x) => x.mediaId === id && x.version === v && x.sha256 === sha) : undefined;
  if (!a) notFound();
  const src = `/api/v1/admin/media/${a.sha256}`;
  return (
    <AdminShell current="medias">
      <SaTitle lede="Consigner une décision de revue du contenu et l’état des pièces de droits. Chaque décision demande une confirmation d’identité récente et s’inscrit au journal d’audit.">
        {a.mediaId} · version {a.version}
      </SaTitle>
      <div className="stack-lg">
        <p>
          <Link className="back-link" href="/admin/medias">← Retour à l’inventaire</Link>
        </p>
        <section className="card stack" aria-labelledby="facts-h">
          <h2 id="facts-h">Fiche</h2>
          <div className="sa-preview">
            {a.kind === "illustration" ? (
              <img src={src} alt={a.label} width={a.widthPx ?? undefined} height={a.heightPx ?? undefined} />
            ) : (
              <audio controls preload="none" src={src}>
                <track kind="captions" />
              </audio>
            )}
          </div>
          <dl className="sa-kv">
            <dt>Type</dt>
            <dd>{a.kind === "audio" ? `Audio (${a.mime}, ${((a.durationMs ?? 0) / 1000).toFixed(1)} s)` : `Illustration (${a.mime}, ${a.widthPx}×${a.heightPx})`}</dd>
            <dt>{a.kind === "audio" ? "Transcription" : "Texte alternatif"}</dt>
            <dd>{a.label}</dd>
            <dt>Série</dt>
            <dd>{SERIES_LABEL[a.series]}</dd>
            <dt>Empreinte SHA-256</dt>
            <dd>
              <code className="hash">{a.sha256}</code>
            </dd>
            <dt>Manifestes</dt>
            <dd>{a.manifests.length}</dd>
            <dt>Statut de diffusion du manifeste</dt>
            <dd>Évaluation locale seulement ({a.eligibility})</dd>
            <dt>Production</dt>
            <dd>Non diffusable : {a.blockers.map((b) => BLOCKER_FR[b]).join(" · ")}</dd>
            <dt>Dernière décision</dt>
            <dd>
              {a.review
                ? `${DECISION_FR[a.review.decision]} · ${RIGHTS_FR[a.review.rights]} · ${fmtDateTime(a.review.recordedAt)}${a.review.byMe ? " (par vous)" : ""} · ${a.review.eventCount} décision(s) au total`
                : "Aucune"}
            </dd>
            {a.review?.note ? (
              <>
                <dt>Note</dt>
                <dd>{a.review.note}</dd>
              </>
            ) : null}
          </dl>
        </section>
        <section className="card stack" aria-labelledby="form-h">
          <h2 id="form-h">Consigner une décision</h2>
          <MediaReviewForm mediaId={a.mediaId} version={a.version} sha256={a.sha256} actorId={page.actor.userId} />
        </section>
      </div>
    </AdminShell>
  );
}

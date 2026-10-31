import type { Metadata } from "next";
import Link from "next/link";
import { EditorialShell, EdTitle } from "@/components/editorial/EditorialShell";
import { StaffAreaPage } from "@/components/shell/StaffAreaDenied";
import { Icon } from "@/components/ui/Icon";
import { withEditorialPage } from "@/server/pages/editorial";

export const metadata: Metadata = { title: "Administration pédagogique" };

/**
 * Any other /pedagogie path. Closed area (the default, and every non-editorial adult): the
 * Phase 3B safe / refused state, unchanged. Open fixture area: an editorial « not found » view
 * with no data.
 */
export default async function PedagogyUnknownPage() {
  const page = await withEditorialPage(() => Promise.resolve(null));
  if (page.kind === "closed") return <StaffAreaPage area="pedagogie" />;
  return (
    <EditorialShell roles={page.roles} actor={page.actor.userId} scope={page.scope}>
      <div className="page-head">
        <EdTitle>Page introuvable</EdTitle>
        <p className="lede">Cette adresse ne correspond à aucune page de l’administration pédagogique.</p>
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

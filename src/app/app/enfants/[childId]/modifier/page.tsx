import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ChildAvatar } from "@/components/children/ChildAvatar";
import { ManageChild } from "@/components/children/ManageChild";
import { AppShell, householdLabel } from "@/components/shell/AppShell";
import { Icon } from "@/components/ui/Icon";
import { Notice } from "@/components/ui/Notice";
import { enrollmentLine } from "@/server/pages/children";
import { formatDateFr, loadFamilyContext } from "@/server/pages/family";
import { getChild } from "@/server/services/children";
import { LEVEL_LABEL } from "@/shared/contracts/children";
import { familyHref } from "@/shared/links";

export const metadata: Metadata = { title: "Gérer le profil" };

/**
 * Profile management, opened from the authorised child (its own household is displayed).
 * Unreadable child: 404 « Profil introuvable ». Readable but not the owner (caregiver):
 * a denial without any management control; the API answers 403 to such a write anyway.
 */
export default async function ManageChildPage({
  params,
  searchParams,
}: {
  params: Promise<{ childId: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { childId } = await params;
  const ctx = await loadFamilyContext(
    async (a, tx) => {
      const r = await getChild(tx, a, childId);
      return r.kind === "ok" ? r.child : null;
    },
    (c) => c?.householdId ?? null,
    { searchParams: await searchParams },
  );
  const child = ctx.data;
  if (!child) notFound();
  const e = child.activeEnrollment;
  const back = familyHref(`/app/enfants/${child.id}`, child.householdId);
  return (
    <AppShell current="enfants" email={ctx.actor.email} household={ctx.household} households={ctx.households}>
      {ctx.aligned ? (
        <Notice tone="sage" icon="home" role="status">
          <p>
            Foyer affiché : <strong>{householdLabel(ctx.household)}</strong>, celui de ce profil.
          </p>
        </Notice>
      ) : null}
      <div className="page-head">
        <Link className="back-link" href={back}>
          <Icon name="back" />
          Profil de {child.preferredName}
        </Link>
        <div className="kid-head">
          <ChildAvatar name={child.preferredName} level={e?.level ?? null} archived={child.archivedAt !== null} size="lg" />
          <div>
            <h1>Gérer le profil de {child.preferredName}</h1>
            <p className="kid-id">
              {e ? `${LEVEL_LABEL[e.level]} · année ${e.academicYear}` : "Sans inscription en cours"} · profil privé de votre foyer
            </p>
          </div>
        </div>
      </div>
      {child.access === "owner" ? (
        <ManageChild
          child={{
            id: child.id,
            name: child.preferredName,
            version: child.version,
            englishSupportStep: child.englishSupportStep,
            archivedLabel: child.archivedAt ? formatDateFr(child.archivedAt) : null,
            active: e ? { level: e.level, startDate: e.startDate, line: enrollmentLine(e), openedLabel: formatDateFr(e.openedAt) } : null,
            previous: child.previousEnrollments.map((p) => ({ id: p.id, line: enrollmentLine(p), closedLabel: p.closedAt ? formatDateFr(p.closedAt) : "" })),
          }}
        />
      ) : (
        <div className="denied" role="alert">
          <span className="icon-wrap">
            <Icon name="lock" className="icon-lg" />
          </span>
          <h2>Action réservée au propriétaire du foyer</h2>
          <p>Vous pouvez consulter ce profil, mais pas le modifier, changer son niveau ni l’archiver.</p>
          <Link className="btn btn-secondary" href={back}>
            <Icon name="back" />
            Revenir au profil
          </Link>
        </div>
      )}
    </AppShell>
  );
}

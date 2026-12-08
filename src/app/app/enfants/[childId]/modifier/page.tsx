import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ChildAvatar } from "@/components/children/ChildAvatar";
import { ManageChild } from "@/components/children/ManageChild";
import { GRADE_LABEL_FR } from "@/components/v2/pilot-family/copy";
import { canUseV2 } from "@/server/v2/feature";
import { AppShell, householdLabel } from "@/components/shell/AppShell";
import { Icon } from "@/components/ui/Icon";
import { Notice } from "@/components/ui/Notice";
import { enrollmentLine } from "@/server/pages/children";
import { formatDateFr, loadFamilyContext } from "@/server/pages/family";
import { childClassesOf, classLabel, NO_CLASSES } from "@/server/services/child-class";
import { getChild } from "@/server/services/children";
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
      if (r.kind !== "ok") return null;
      // TEKA-V2-P07B: the V2 class of the child (none unless its household is admitted; no V2 module while V2 is off).
      const grades = canUseV2() ? await (await import("@/server/v2/pilot/family")).pilotGradesOf(tx, r.child.householdId) : null;
      // TEKA-V2-P07B1 (TD-1): the canonical class, read whether or not V2 is on (V1 fallback / rollback).
      const classes = await childClassesOf(tx, r.child.householdId);
      return { child: r.child, grade: grades?.get(r.child.id) ?? null, classes };
    },
    (c) => c?.child.householdId ?? null,
    { searchParams: await searchParams },
  );
  const child = ctx.data?.child;
  if (!child) notFound();
  const e = child.activeEnrollment;
  const v2 = ctx.mode === "v2";
  const grade = ctx.data?.grade ?? null;
  const classes = ctx.data?.classes ?? NO_CLASSES;
  const canonical = classes.byChild.get(child.id) ?? null;
  const label = classLabel(classes, { id: child.id, archived: child.archivedAt !== null, v1Level: e?.level ?? null });
  const back = familyHref(v2 ? "/app/enfants" : `/app/enfants/${child.id}`, child.householdId);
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
          {v2 ? "Mes enfants" : `Profil de ${child.preferredName}`}
        </Link>
        <div className="kid-head">
          <ChildAvatar name={child.preferredName} level={v2 ? null : (e?.level ?? null)} archived={child.archivedAt !== null} size="lg" />
          <div>
            <h1>Gérer le profil de {child.preferredName}</h1>
            <p className="kid-id">
              {v2 ? (grade ? `${GRADE_LABEL_FR[grade]} · année 2026-2027` : "Classe à choisir") : canonical ? `${label} · année ${canonical.academicYearId}` : e ? `${label} · année ${e.academicYear}` : "Sans inscription en cours"} · profil
              privé de votre foyer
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
            previous: child.previousEnrollments.map((p) => ({ id: p.id, line: classes.v2Household ? `Inscription de l’ancienne version · ${p.academicYear}` : enrollmentLine(p), closedLabel: p.closedAt ? formatDateFr(p.closedAt) : "" })),
          }}
          v2Class={
            v2
              ? { label: grade ? GRADE_LABEL_FR[grade] : null, changeHref: familyHref(`/app/pilote/${child.id}?parents=1`, child.householdId) }
              : canonical
                ? // V1 screens for a child whose class lives in V2: the class is shown, never changed through the V1 level.
                  { label, changeHref: null }
                : null
          }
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

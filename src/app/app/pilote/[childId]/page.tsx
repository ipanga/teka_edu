import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ChildAvatar } from "@/components/children/ChildAvatar";
import { AppShell, householdLabel } from "@/components/shell/AppShell";
import { Icon } from "@/components/ui/Icon";
import { Notice } from "@/components/ui/Notice";
import { PilotFamilyChild } from "@/components/v2/pilot-family/PilotFamilyChild";
import { FAMILY_COPY as C } from "@/components/v2/pilot-family/copy";
import f from "@/components/v2/pilot-family/pilot-family.module.css";
import { canUseV2Foundations } from "@/server/v2/feature";
import { lessonParam } from "@/shared/contracts/v2/pilot-transport";
import { familyHref } from "@/shared/links";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Pilote V2" };

/**
 * TEKA-V2-P03 family pilot of ONE child (fixture only; docs/v2-phase03/PAGES.md).
 * Gate FIRST (generic 404 before params, session, actor, database or family modules). Enabled:
 * the child is authorised on the server with the existing family helpers against its OWN
 * household (getChild: unknown, other household, not granted = the same 404, naming nobody);
 * an archived child is a 404 too (the pilot is for active children only). The page renders the
 * shell, the child's preferred name and the client view; every pilot datum comes from the pilot
 * API through the shared transport.
 */
export default async function PilotChildPage({
  params,
  searchParams,
}: {
  params: Promise<{ childId: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  if (!canUseV2Foundations()) notFound();
  const [{ loadFamilyContext }, { getChild }] = await Promise.all([import("@/server/pages/family"), import("@/server/services/children")]);
  const { childId } = await params;
  const sp = await searchParams;
  const ctx = await loadFamilyContext(
    async (a, tx) => {
      const r = await getChild(tx, a, childId);
      return r.kind === "ok" ? r.child : null;
    },
    (c) => c?.householdId ?? null,
    { searchParams: sp },
  );
  const child = ctx.data;
  if (!child || child.archivedAt !== null) notFound();
  const hid = child.householdId;
  return (
    <AppShell current="enfants" email={ctx.actor.email} household={ctx.household} households={ctx.households}>
      {/* data-pilot-chrome: hidden (the h1 kept for assistive tech) while the child plays; see pilot-immersive.css. */}
      <div className={f.chrome} data-pilot-chrome="">
        {ctx.aligned ? (
          <Notice tone="sage" icon="home" role="status">
            <p>
              Foyer affiché : <strong>{householdLabel(ctx.household)}</strong>, celui de ce profil.
            </p>
          </Notice>
        ) : null}
        <div className="page-head">
          <Link className="back-link" href={familyHref("/app/pilote", hid)}>
            <Icon name="back" />
            {C.childBack}
          </Link>
          <div className="kid-head">
            {/* No level mark: the V1 level is not the pilot grade (see « Niveau pilote » below). */}
            <ChildAvatar name={child.preferredName} level={null} size="lg" />
            <div>
              <h1>{child.preferredName}</h1>
              <p className="kid-id">{C.entryTitle}</p>
            </div>
          </div>
          <div className="row">
            <Link className="btn btn-secondary" href={familyHref(`/app/enfants/${child.id}`, hid)}>
              <Icon name="user" />
              {C.childProfile}
            </Link>
          </div>
        </div>
      </div>
      <PilotFamilyChild
        childId={child.id}
        childName={child.preferredName}
        initialLesson={lessonParam(sp.lecon)}
        hrefs={{ pilot: familyHref("/app/pilote", hid), profile: familyHref(`/app/enfants/${child.id}`, hid) }}
      />
    </AppShell>
  );
}

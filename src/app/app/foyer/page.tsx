import type { Metadata } from "next";
import { InvitationList } from "@/components/household/InvitationList";
import { InviteForm } from "@/components/household/InviteForm";
import { Members } from "@/components/household/Members";
import type { InvitationRowData, KidOption, MemberRowData } from "@/components/household/types";
import { AppShell } from "@/components/shell/AppShell";
import { Notice } from "@/components/ui/Notice";
import { formatDateFr, loadFamilyContext } from "@/server/pages/family";
import { childClassesOf, classLabel } from "@/server/services/child-class";
import { listChildren } from "@/server/services/children";
import { listInvitations } from "@/server/services/invitations";
import { listMembers } from "@/server/services/members";
import type { InvitationView, MembersList } from "@/shared/contracts/invitations";

export const metadata: Metadata = { title: "Mon foyer" };

function invitationDate(i: InvitationView): string {
  switch (i.status) {
    case "pending":
      return `expire le ${formatDateFr(i.expiresAt)}`;
    case "accepted":
      return i.acceptedAt ? `acceptée le ${formatDateFr(i.acceptedAt)}` : "acceptée";
    case "revoked":
      return i.revokedAt ? `annulée le ${formatDateFr(i.revokedAt)}` : "annulée";
    case "expired":
      return `expirée le ${formatDateFr(i.expiresAt)}`;
  }
}

/**
 * « Mon foyer » of the DISPLAYED household: its members (every viewer), and for the owner
 * the invitation form and the invitation list. Everything shown was read for this adult
 * in the request-context transaction (application rules + row-level security): a
 * caregiver never receives another caregiver's grants, an ungranted child's name or the
 * invitations.
 */
export default async function HouseholdPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { actor, household, households, data } = await loadFamilyContext(
    async (a, tx, d) => {
      const hid = d.displayed.id;
      const members = await listMembers(tx, a, hid);
      const list: MembersList | null = members.ok ? members.list : null;
      if (d.displayed.myRole !== "owner") return { members: list, kids: [] as KidOption[], invitations: [] as InvitationView[] };
      const children = (await listChildren(tx, a, hid))?.children ?? [];
      const invitations = await listInvitations(tx, a, hid);
      // TEKA-V2-P07B1 (TD-1): the canonical class (open V2 class first), never the V1 placeholder of a V2 child.
      const classes = await childClassesOf(tx, hid);
      const kids: KidOption[] = children.map((c) => ({
        id: c.id,
        name: c.preferredName,
        levelLabel: classLabel(classes, { id: c.id, archived: c.archivedAt !== null, v1Level: c.activeEnrollment?.level ?? null }),
        archived: c.archivedAt !== null,
      }));
      return { members: list, kids, invitations: invitations.ok ? invitations.items : [] };
    },
    undefined,
    { searchParams: await searchParams },
  );
  const owner = household.myRole === "owner";
  const members: MemberRowData[] = (data?.members?.items ?? []).map((m) => ({
    membershipId: m.membershipId,
    role: m.role,
    email: m.email,
    isMe: m.isMe,
    sinceLabel: formatDateFr(m.since),
    version: m.version,
    grants: m.grants ? m.grants.map((g) => ({ childId: g.childId, name: g.preferredName, permission: g.permission })) : null,
  }));
  const invitations: InvitationRowData[] = (data?.invitations ?? []).map((i) => ({
    id: i.id,
    email: i.email,
    status: i.status,
    dateLabel: invitationDate(i),
    grants: i.grants.map((g) => ({ childId: g.childId, name: g.preferredName, permission: g.permission })),
  }));
  const kids = data?.kids ?? [];
  const others = Math.max(0, members.length - 1);
  return (
    <AppShell current="foyer" email={actor.email} household={household} households={households}>
      <div className="page-head">
        <h1>Mon foyer</h1>
        <p className="lede">Un espace privé : seuls les adultes membres du foyer y ont accès.</p>
      </div>
      <div className="stack-lg manage-col">
        <section className="card stack" aria-labelledby="hh-details">
          <h2 id="hh-details">Informations</h2>
          <dl className="kv-table">
            <dt>Nom du foyer</dt>
            <dd>{household.displayName ?? "Sans nom"}</dd>
            <dt>Votre rôle</dt>
            <dd>{owner ? "Propriétaire" : "Aidant·e"}</dd>
            <dt>Créé le</dt>
            <dd>{formatDateFr(household.createdAt)}</dd>
            <dt>Adultes</dt>
            <dd>{others === 0 ? "Vous seul·e pour l’instant" : `Vous et ${others} autre${others > 1 ? "s" : ""} adulte${others > 1 ? "s" : ""}`}</dd>
          </dl>
        </section>
        <Members householdId={household.id} isOwner={owner} members={members} kids={kids} />
        {owner ? (
          <>
            <InviteForm householdId={household.id} kids={kids.filter((k) => !k.archived)} />
            <InvitationList householdId={household.id} items={invitations} />
          </>
        ) : (
          <Notice tone="sage" icon="lock" role="note">
            <p>
              Le propriétaire du foyer gère les profils, les invitations et les accès. Vous voyez seulement les profils qui vous ont été confiés.
            </p>
          </Notice>
        )}
      </div>
    </AppShell>
  );
}

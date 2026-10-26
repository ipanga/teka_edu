import type { GrantPermission, InvitationStatusView } from "@/shared/contracts/invitations";

/** Server-prepared, already formatted data for « Mon foyer » (no date formatting in the browser). */
export type KidOption = { id: string; name: string; levelLabel: string; archived: boolean };

export type MemberRowData = {
  membershipId: string;
  role: "owner" | "caregiver";
  /** Full for the owner and oneself, masked otherwise (decided on the server). */
  email: string;
  isMe: boolean;
  sinceLabel: string;
  version: number | null;
  /** null = not shown to this viewer. */
  grants: { childId: string; name: string; permission: GrantPermission }[] | null;
};

export type InvitationRowData = {
  id: string;
  email: string;
  status: InvitationStatusView;
  dateLabel: string;
  grants: { childId: string; name: string; permission: GrantPermission }[];
};

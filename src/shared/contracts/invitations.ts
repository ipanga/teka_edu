/**
 * Phase 3B.2 contracts: caregiver invitations, household members and per-child grants.
 * Every request object is strict (unknown field -> 422 unknown_field): no household,
 * owner, inviter, role, status, expiry, token hash or membership id is ever accepted from
 * the client where the server derives it.
 */
import { z } from "zod";
import { emailField } from "./auth";

export const GRANT_PERMISSIONS = ["read", "record"] as const;
export type GrantPermission = (typeof GRANT_PERMISSIONS)[number];
export const PERMISSION_LABEL: Record<GrantPermission, string> = {
  read: "Lire les progrès",
  record: "Lire et enregistrer séances et observations",
};
export const PERMISSION_SHORT: Record<GrantPermission, string> = { read: "lecture", record: "lecture et saisie" };

/** Upper bound of children named in one invitation or one grant replacement. */
export const MAX_GRANTS = 30;
export const INVITATION_TTL_DAYS = 7;

const lowerUuid = z.uuid().transform((v) => v.toLowerCase());
const expectedVersion = z.number().int().min(1).max(2_000_000_000);

const grantInput = z.strictObject({
  childId: lowerUuid,
  permission: z.enum(GRANT_PERMISSIONS, { message: "invalid_permission" }),
});

/** A list of (child, permission) naming every child at most once. */
const grantList = z
  .array(grantInput)
  .max(MAX_GRANTS, { message: "too_many" })
  .superRefine((list, ctx) => {
    const seen = new Set<string>();
    list.forEach((g, i) => {
      if (seen.has(g.childId)) ctx.addIssue({ code: "custom", path: [i, "childId"], message: "duplicate_child" });
      seen.add(g.childId);
    });
  });

/**
 * POST /api/v1/households/{hid}/invitations (Idempotency-Key). The address is canonical
 * (trimmed, lower case: the authentication library's own form). Grants may be empty (a
 * caregiver has no child access by default); none is pre-selected by the interface.
 */
export const createInvitationBody = z.strictObject({ email: emailField, grants: grantList });
export type CreateInvitationBody = z.infer<typeof createInvitationBody>;

/** POST /api/v1/invitations/handoff: the token read once from the link's fragment. */
export const handoffBody = z.strictObject({ token: z.string().max(128) });

/** Bodies without fields (preview, accept, revoke, leave, clear). */
export const noFieldsBody = z.strictObject({});

/**
 * PUT /api/v1/households/{hid}/members/{mid}/grants: the COMPLETE set of the caregiver's
 * grants (a child that is not listed has no access; an empty list revokes everything).
 */
export const replaceGrantsBody = z.strictObject({ grants: grantList, expectedVersion });
export type ReplaceGrantsBody = z.infer<typeof replaceGrantsBody>;

/** DELETE /api/v1/households/{hid}/members/{mid}. */
export const removeMemberBody = z.strictObject({ expectedVersion });

export type InvitationStatusView = "pending" | "accepted" | "revoked" | "expired";
export type GrantView = { childId: string; preferredName: string; permission: GrantPermission };

export type InvitationView = {
  id: string;
  email: string;
  /** "expired" also when a pending invitation has passed its expiry (derived). */
  status: InvitationStatusView;
  grants: GrantView[];
  createdAt: string;
  expiresAt: string;
  acceptedAt: string | null;
  revokedAt: string | null;
};

export type EmailDelivery = "sent" | "failed" | "not_resent";

export type InvitationCreated = {
  invitation: { id: string; status: "pending"; expiresAt: string };
  grants: { childId: string; permission: GrantPermission }[];
  /** Whether the e-mail reached the local test inbox; replays never re-send it. */
  emailDelivery: EmailDelivery;
};

/** Preview for the verified addressee holding the token (no id, no household label). */
export type InvitationPreview =
  | { status: "pending"; grants: { preferredName: string; permission: GrantPermission }[]; expiresAt: string }
  | { status: "accepted" };

export type InvitationAccepted = { householdId: string; membershipId: string; grants: { childId: string; permission: GrantPermission }[] };
/** Same-recipient replay: the existing membership id only; nothing is created or restored. */
export type InvitationReplayed = { membershipId: string; replay: true };

/*
 * Shapes of the success bodies the browser dereferences (postJson/sendJson `shape`). A body
 * that does not match is UNUSABLE (the request may still have taken effect): it never
 * becomes a success, a failure or a decision in the interface. Body content authorizes
 * nothing; the server stays the only authority.
 */
const instant = z.string().refine((v) => !Number.isNaN(Date.parse(v)));
const responsePermission = z.enum(GRANT_PERMISSIONS);
const responseChildGrants = z.array(z.object({ childId: z.uuid(), permission: responsePermission }));

export const invitationPreviewResponse: z.ZodType<InvitationPreview> = z.union([
  z.object({ status: z.literal("pending"), grants: z.array(z.object({ preferredName: z.string(), permission: responsePermission })), expiresAt: instant }),
  z.object({ status: z.literal("accepted") }),
]);

export const invitationAcceptResponse: z.ZodType<InvitationAccepted | InvitationReplayed> = z.union([
  z.object({ membershipId: z.uuid(), replay: z.literal(true) }),
  z.object({ householdId: z.uuid(), membershipId: z.uuid(), grants: responseChildGrants }),
]);

export const invitationCreatedResponse: z.ZodType<InvitationCreated> = z.object({
  invitation: z.object({ id: z.uuid(), status: z.literal("pending"), expiresAt: instant }),
  grants: responseChildGrants,
  emailDelivery: z.enum(["sent", "failed", "not_resent"]),
});

export type MemberView = {
  membershipId: string;
  role: "owner" | "caregiver";
  /** Full address for the owner and for oneself; masked otherwise. */
  email: string;
  isMe: boolean;
  since: string;
  /** Owner only: the version to send with a grant change or a removal. */
  version: number | null;
  /**
   * Caregiver grants: the owner sees everyone's; a caregiver only their own (null = not
   * shown). Owners have no grant list (they read every child).
   */
  grants: GrantView[] | null;
};

export type MembersList = { myRole: "owner" | "caregiver"; items: MemberView[] };

import { z } from "zod";

export const HOUSEHOLD_NAME_MAX = 40;

function normalizeName(value: string | null | undefined): string | null {
  const s = (value ?? "").normalize("NFC").trim().replace(/\s+/g, " ");
  return s.length === 0 ? null : s;
}

/** POST /api/v1/households body. The owner is always the authenticated actor. */
export const createHouseholdBody = z
  .strictObject({ displayName: z.string().max(400).nullable().optional() })
  .transform((b) => ({ displayName: normalizeName(b.displayName) }))
  .refine((b) => b.displayName === null || Array.from(b.displayName).length <= HOUSEHOLD_NAME_MAX, {
    path: ["displayName"],
    message: "too_long",
  })
  .refine((b) => b.displayName === null || !/\p{Cc}|\p{Cf}/u.test(b.displayName), {
    path: ["displayName"],
    message: "invalid_characters",
  });

export type CreateHouseholdBody = z.infer<typeof createHouseholdBody>;

export const householdIdParam = z.uuid();

export type HouseholdRole = "owner" | "caregiver";

export type HouseholdView = {
  id: string;
  displayName: string | null;
  createdAt: string;
  myRole: HouseholdRole;
  version: number;
};

export type HouseholdCreated = { id: string; role: "owner"; version: number };

export type MeView = {
  id: string;
  email: string;
  emailVerified: boolean;
  status: "active";
  /**
   * Phase 3B.3: the adult's unrevoked global roles. Non-empty only for a second-factor
   * session (8 h absolute); staff FUNCTIONS stay unavailable, and a role gives no household.
   */
  globalRoles: ("superadmin" | "pedagogical_admin" | "editorial_owner")[];
  /** mfa: THIS session was established with the second factor (assurance, not enrolment). */
  session: { mfa: boolean; expiresAt: string };
  memberships: { householdId: string; role: HouseholdRole }[];
};

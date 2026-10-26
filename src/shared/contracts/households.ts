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
  /** Staff functions are disabled in Phase 3A; this list is always empty for a usable session. */
  globalRoles: [];
  session: { mfa: false; expiresAt: string };
  memberships: { householdId: string; role: HouseholdRole }[];
};

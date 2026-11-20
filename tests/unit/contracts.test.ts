import { describe, expect, it } from "vitest";
import { emailOnlyBody, resetPasswordBody, signInBody, signUpBody } from "@/shared/contracts/auth";
import { LEGAL_NOTICE_VERSION } from "@/shared/legal";
import { createHouseholdBody } from "@/shared/contracts/households";
import { validate } from "@/server/http/request";

const consent = { adult: true, privacy: true, transfer: true, version: LEGAL_NOTICE_VERSION } as const;

describe("auth request contracts (strict)", () => {
  it("require the exact sign-up consent (all true, current notice version, no extra field)", () => {
    expect(signUpBody.safeParse({ email: "a@exemple.test", password: "x", consent }).success).toBe(true);
    for (const c of [undefined, { ...consent, transfer: false }, { ...consent, privacy: false }, { ...consent, adult: false }, { ...consent, version: "2000-01-01" }, { ...consent, extra: true }]) {
      expect(signUpBody.safeParse({ email: "a@exemple.test", password: "x", consent: c }).success).toBe(false);
    }
  });

  it("normalise the e-mail address", () => {
    expect(signUpBody.parse({ email: "  Nadia.Parent@Exemple.TEST ", password: "x", consent }).email).toBe("nadia.parent@exemple.test");
  });

  it.each([["role"], ["name"], ["emailVerified"], ["status"], ["registrationOrigin"], ["callbackURL"], ["image"], ["rememberMe"]])(
    "reject the extra sign-up field %s",
    (field) => {
      const r = signUpBody.safeParse({ email: "a.parent@exemple.test", password: "x", consent, [field]: "superadmin" });
      expect(r.success).toBe(false);
    },
  );

  it("reject extra fields on sign-in, resend and reset", () => {
    expect(signInBody.safeParse({ email: "a@exemple.test", password: "x", callbackURL: "https://evil.example" }).success).toBe(false);
    expect(emailOnlyBody.safeParse({ email: "a@exemple.test", redirectTo: "https://evil.example" }).success).toBe(false);
    expect(resetPasswordBody.safeParse({ newPassword: "x", token: "abcDEF1234567890abcdef12", userId: "u" }).success).toBe(false);
  });

  it("report unknown fields as 422 unknown_field", async () => {
    const r = validate(signUpBody, { email: "a@exemple.test", password: "x", consent, role: "superadmin" });
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(r.response.status).toBe(422);
      const body = (await r.response.json()) as { code: string; errors: { field: string }[] };
      expect(body.code).toBe("unknown_field");
      expect(body.errors).toEqual([{ field: "role", code: "unknown_field" }]);
      expect(r.response.headers.get("cache-control")).toContain("no-store");
    }
  });
});

describe("household contract", () => {
  it("normalises the optional name", () => {
    expect(createHouseholdBody.parse({}).displayName).toBeNull();
    expect(createHouseholdBody.parse({ displayName: null }).displayName).toBeNull();
    expect(createHouseholdBody.parse({ displayName: "   " }).displayName).toBeNull();
    expect(createHouseholdBody.parse({ displayName: "  Notre   famille " }).displayName).toBe("Notre famille");
  });

  it("limits the name to 40 code points (after NFC) and refuses control characters", () => {
    const eAcute = String.fromCodePoint(0xe9);
    const eDecomposed = "e" + String.fromCodePoint(0x301); // NFC folds it into one code point
    expect(createHouseholdBody.safeParse({ displayName: eAcute.repeat(40) }).success).toBe(true);
    expect(createHouseholdBody.safeParse({ displayName: eDecomposed.repeat(40) }).success).toBe(true);
    expect(createHouseholdBody.safeParse({ displayName: eAcute.repeat(41) }).success).toBe(false);
    const rlo = String.fromCodePoint(0x202e); // right-to-left override (format character)
    const bell = String.fromCodePoint(0x07); // control character
    expect(createHouseholdBody.safeParse({ displayName: `Notre${rlo}famille` }).success).toBe(false);
    expect(createHouseholdBody.safeParse({ displayName: `Notre${bell}famille` }).success).toBe(false);
  });

  it("refuses client-chosen owner, user or household identifiers", () => {
    for (const field of ["ownerId", "userId", "householdId", "role", "status"]) {
      expect(createHouseholdBody.safeParse({ displayName: "A", [field]: "x" }).success).toBe(false);
    }
  });
});

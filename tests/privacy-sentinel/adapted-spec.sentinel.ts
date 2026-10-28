/**
 * DELIBERATE FAILURES with a random NON-SECRET sentinel (B3-PRIVACY-ADAPTED-SPECS), run only
 * by scripts/test/integration-privacy-gate.ts. Each failing test reproduces an assertion
 * style of the pre-3B.3 specs on bearer-like values that reached the test through the
 * SHARED harness path (registerResponseSecrets, as in h.call; cookieJar): the raw child
 * output prints the sentinel; the parent runner (scripts/test/run-redacted.ts) must emit
 * none of it, keep the failure locations and exit non-zero. No real secret is involved.
 */
import { mkdirSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { cookieJar } from "../integration/helpers/auth-harness";
import { registerLink, registerMailRecipient, registerPrivate, registerResponseSecrets } from "../integration/helpers/secrets";

const S = process.env.TEKA_PRIVACY_SENTINEL ?? "";
const NOTE = process.env.TEKA_PRIVACY_PRIVATE_NOTE ?? "";
const NAME = process.env.TEKA_PRIVACY_PRIVATE_NAME ?? "";

/** A harness-like response carrying sentinel-derived cookies and one-time JSON fields. */
async function sentinelResponse(): Promise<Response> {
  const headers = new Headers({ "content-type": "application/json" });
  headers.append("Set-Cookie", `teka3c.mfa=${S}m; Path=/api/v1/mfa; Max-Age=600; HttpOnly; SameSite=Strict`);
  headers.append("Set-Cookie", `teka3c.session_token=${encodeURIComponent(`${S}t.${S}g/+=`)}; Path=/; Max-Age=1209600; HttpOnly; SameSite=Lax`);
  const res = new Response(JSON.stringify({ status: "enrolled", manualKey: `${S}k`, recoveryCodes: [`${S}r1`, `${S}r2`] }), { status: 200, headers });
  return registerResponseSecrets(res);
}

describe("adapted-spec assertion styles on registered harness values (expected failures)", () => {
  it("array length assertion prints the cookie array", async () => {
    expect(S.length).toBeGreaterThan(10);
    const cookies = (await sentinelResponse()).headers.getSetCookie();
    expect(cookies).toHaveLength(3);
  });

  it("regex assertion prints the cookie string", async () => {
    const cookies = (await sentinelResponse()).headers.getSetCookie();
    expect(cookies[0]).toMatch(/^teka3c\.mfa=never$/);
  });

  it("cookie jar equality prints the decoded session value", async () => {
    expect(cookieJar(await sentinelResponse())).toBe("teka3c.session_token=never");
  });

  it("a thrown error message carries the values", async () => {
    const cookies = (await sentinelResponse()).headers.getSetCookie();
    throw new Error(`unexpected cookies: ${cookies.join(" | ")}`);
  });

  it("body equality prints the one-time JSON fields", async () => {
    expect(await (await sentinelResponse()).json()).toEqual({ status: "enrolled" });
  });

  // Phase 3C.2 (R10): private learning identifiers, a child name and a note registered from a
  // learning-shaped response body (no Set-Cookie at all), then printed by a failed equality.
  it("body equality prints private learning ids, a child name and a note", async () => {
    const headers = new Headers({ "content-type": "application/json" });
    const res = await registerResponseSecrets(
      new Response(JSON.stringify({ sessionId: `${S}s`, eventId: `${S}e`, childId: `${S}c`, existingSessionId: `${S}x`, preferredName: `${S}n`, note: `${S}o` }), { status: 201, headers }),
    );
    expect(await res.json()).toEqual({ sessionId: "never" });
  });

  // C2-PRIVATE-UNICODE-TRUNCATION: fictional NONSECRET private values with accents,
  // punctuation, a newline and non-Latin letters (given by the gate, never in this file).
  it("string equality prints a private note of a learning response, abbreviated and as a diff", async () => {
    const headers = new Headers({ "content-type": "application/json" });
    const res = await registerResponseSecrets(new Response(JSON.stringify({ session: { id: `${S}i`, note: NOTE } }), { status: 200, headers }));
    const body = (await res.json()) as { session: { note: string } };
    expect(body.session.note).toBe("never");
  });

  // Phase 3C.3: an observation-shaped response (named ids, correction links, a Unicode note,
  // the opaque cursor) registered by the shared harness path, then printed by a failed equality.
  it("body equality prints observation ids, correction links, a note and the history cursor", async () => {
    const headers = new Headers({ "content-type": "application/json" });
    const res = await registerResponseSecrets(
      new Response(
        JSON.stringify({
          childId: `${S}c`,
          observations: [
            {
              observationId: `${S}o1`,
              competencyId: "TK-PS-LNG-ORL-01",
              note: NOTE,
              supersedes: { supersedesObservationId: `${S}o0`, observedOn: "2026-10-20" },
              supersededBy: { supersededByObservationId: `${S}o2`, observedOn: "2026-10-22" },
            },
          ],
          nextCursor: `${S}cur`,
          totalRecords: 3,
        }),
        { status: 200, headers },
      ),
    );
    expect(await res.json()).toEqual({ observations: [] });
  });

  it("object equality prints a private name and note created directly before the assertion", () => {
    registerPrivate(NAME);
    registerPrivate(NOTE);
    expect({ preferredName: NAME, note: NOTE }).toEqual({ preferredName: "never" });
  });

  // Phase 3D.1: a mail capture (recipient address, one-time reset link, provider error text
  // embedding the recipient) registered through the SHARED mail helpers of the recording
  // mailer / capture transports, then printed by a failed equality.
  it("mail capture equality prints the recipient, the one-time link and a vendor text embedding the recipient", () => {
    const to = `${S}m@exemple.test`;
    const url = `http://localhost:3000/api/v1/auth/reset-password/${S}t?callbackURL=%2Fmot-de-passe`;
    registerMailRecipient(to);
    registerLink(url);
    expect({ to, url, vendor: `The ${to} recipient is not allowed` }).toEqual({ to: "never" });
  });
});

describe("artifacts", () => {
  it("an artifact written during the run with a registered value (the parent scan must find and redact it)", async () => {
    const cookies = (await sentinelResponse()).headers.getSetCookie();
    const dir = path.resolve(import.meta.dirname, "../../test-results/privacy-sentinel");
    mkdirSync(dir, { recursive: true });
    writeFileSync(path.join(dir, "in-run-artifact.txt"), `${cookies.join("\n")}\n`);
  });
});

describe("registry", () => {
  it("is a private file (0600) when the parent runner provides one", async () => {
    await sentinelResponse();
    const file = process.env.TEKA_SECRET_REGISTRY;
    if (!file) return;
    expect(statSync(file).mode & 0o777).toBe(0o600);
    expect(statSync(file).size).toBeGreaterThan(0);
  });
});

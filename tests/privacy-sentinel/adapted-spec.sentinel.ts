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
import { registerResponseSecrets } from "../integration/helpers/secrets";

const S = process.env.TEKA_PRIVACY_SENTINEL ?? "";

/** A harness-like response carrying sentinel-derived cookies and one-time JSON fields. */
async function sentinelResponse(): Promise<Response> {
  const headers = new Headers({ "content-type": "application/json" });
  headers.append("Set-Cookie", `teka3b.mfa=${S}m; Path=/api/v1/mfa; Max-Age=600; HttpOnly; SameSite=Strict`);
  headers.append("Set-Cookie", `teka3b.session_token=${encodeURIComponent(`${S}t.${S}g/+=`)}; Path=/; Max-Age=1209600; HttpOnly; SameSite=Lax`);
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
    expect(cookies[0]).toMatch(/^teka3b\.mfa=never$/);
  });

  it("cookie jar equality prints the decoded session value", async () => {
    expect(cookieJar(await sentinelResponse())).toBe("teka3b.session_token=never");
  });

  it("a thrown error message carries the values", async () => {
    const cookies = (await sentinelResponse()).headers.getSetCookie();
    throw new Error(`unexpected cookies: ${cookies.join(" | ")}`);
  });

  it("body equality prints the one-time JSON fields", async () => {
    expect(await (await sentinelResponse()).json()).toEqual({ status: "enrolled" });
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

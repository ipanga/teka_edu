// Phase 08.3 release stream: sign in the FICTIONAL editorial_owner fixture account (editeur.demo@exemple.test, seeded by
// teka_edu-owner-preview/seed-accounts.mjs) on a loopback app: password step, then TOTP (/api/v1/mfa/totp). Writes the
// session receipt {fictional, role, mfa, cookie} mode 600 for publish-candidates.mjs. Prints the HTTP statuses only.
// usage: node --experimental-strip-types signin-editor.mjs <http://localhost:453x> <out.json>
import fs from "node:fs";
const [origin, out] = process.argv.slice(2);
if (!/^http:\/\/localhost:453[1-9]$/.test(origin ?? "") || !out) { console.error("usage"); process.exit(2); }
const { totpCodeAt, currentTotpSlot } = await import(new URL("../../../../src/server/mfa/totp.ts", import.meta.url).href);
const acc = JSON.parse(fs.readFileSync("/Users/Apple/Documents/AppDev/Flutter/teka_edu-owner-preview/private/accounts.json", "utf8"));
const list = Array.isArray(acc) ? acc : acc.accounts ?? Object.values(acc);
const a = list.find((x) => x && x.email === "editeur.demo@exemple.test");
if (!a?.totpKeyUtf8 || !/@exemple\.test$/.test(a.email)) { console.error("fixture editor account not found"); process.exit(1); }
const post = (p, body, cookie) => fetch(origin + p, { method: "POST", redirect: "manual", body: JSON.stringify(body),
  headers: { "content-type": "application/json", origin, "sec-fetch-site": "same-origin", ...(cookie ? { cookie } : {}) } });
const r1 = await post("/api/v1/auth/sign-in/email", { email: a.email, password: a.password });
const mfa = r1.headers.getSetCookie().map((c) => c.split(";")[0]).find((c) => c.startsWith("teka3e.mfa"));
console.log("password step", r1.status, "mfa cookie", Boolean(mfa));
if (!mfa) process.exit(1);
const code = await totpCodeAt(a.totpKeyUtf8, currentTotpSlot());
const r2 = await post("/api/v1/mfa/totp", { code }, mfa);
const sess = r2.headers.getSetCookie().map((c) => c.split(";")[0]).find((c) => c.startsWith("teka3e.session_token="));
console.log("totp step", r2.status, "session", Boolean(sess));
if (r2.status !== 200 || !sess) process.exit(1);
fs.writeFileSync(out, JSON.stringify({ fictional: true, role: "editorial_owner", mfa: true, cookie: sess.split("=").slice(1).join("=") }), { mode: 0o600, flag: "wx" });

// Phase 05-C exact-V1-image rollback smoke: the edge-side prober (docs/v2-phase05c/ROLLBACK-REHEARSAL.md).
// Run ONLY by `run.sh smoke`, as a one-shot container attached to the isolated, --internal edge network, talking to the V1 web container
// at http://tootiye-prod-web:3000. It plays the part of the Teka-only Traefik route + cloudflared: it adds the edge proof header (read from
// the mounted secret file, never printed) and the Cloudflare-shaped X-Forwarded-For chain (public client hop, then cloudflared 172.30.10.3).
// Stages (one JSON line each; exit 1 when any check fails):
//   edge     health, private-only readiness, ingress refusals (no proof / internal client hop), unauthenticated access
//   signup   one synthetic adult signs up through the edge chain (and a cross-origin sign-up is refused)
//   session  sign-in, /me, households, child creation, the child's session history, tamper / no-proof / isolation negatives
//   revisit  the same adult again: profile, its household, its child, the history route (nothing created)
//   pages    Phase 08 (R10, upgrade.sh): the same adult's V1 family PAGES (server-rendered HTML through the edge chain), for a family
//            whose household also holds V2 learner rows on the upgraded database
// Output carries check names and HTTP statuses only: never a cookie, token, address, password or response body.
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";

/* Node built-in Web globals, declared explicitly (no rule disabled). */
/* global fetch, AbortSignal, Headers */

const WEB = process.env.P05C_WEB ?? "http://tootiye-prod-web:3000";
const proof = readFileSync(process.env.P05C_EDGE_PROOF_FILE ?? "/run/secrets/teka_edge_proof", "utf8").trim();
const ORIGIN = "https://edu.tootiye.com";
const EMAIL = "p05c-rollback@example.invalid";
const PASSWORD = "Rollback-Passphrase-2026-synthetic!";
// Synthetic sign-up consent: same shape as SIGN_UP_CONSENT in tests/integration/helpers/flows.ts (signUpBody is a strict object, so no other fields).
const SIGN_UP_CONSENT = { adult: true, privacy: true, transfer: true, version: "2026-11-20" }; // LEGAL_NOTICE_VERSION in src/shared/legal.ts
const FIXTURE_HOUSEHOLD = "d0000000-0000-4000-8000-000000000001"; // another (fictional) family, created by the repository fixture

const edge = { "x-teka-edge-proof": proof, "x-forwarded-for": "203.0.113.10, 172.30.10.3" };
const jsonHeaders = { "content-type": "application/json", origin: ORIGIN, "sec-fetch-site": "same-origin" };

const checks = [];
const record = (name, status, expected, extra = {}) => {
  const ok = Array.isArray(expected) ? expected.includes(status) : status === expected;
  checks.push({ name, status, expected, ok, ...extra });
  return ok;
};
const call = async (path, { method = "GET", headers = {}, body, cookie } = {}) => {
  const h = { ...headers };
  if (cookie) h.cookie = cookie;
  try {
    const res = await fetch(WEB + path, { method, headers: h, body, redirect: "manual", signal: AbortSignal.timeout(20_000) });
    let json = null;
    if ((res.headers.get("content-type") ?? "").includes("json")) json = await res.json().catch(() => null);
    else await res.arrayBuffer().catch(() => undefined);
    return { status: res.status, json, setCookie: res.headers.getSetCookie?.() ?? [], headers: res.headers };
  } catch {
    return { status: 0, json: null, setCookie: [], headers: new Headers() };
  }
};
const cookieHeader = (setCookie) => setCookie.map((c) => c.split(";")[0]).join("; ");

async function edgeStage() {
  record("health (liveness)", (await call("/api/health")).status, 200);
  record("readiness via the edge is a fixed 404 (private probe only)", (await call("/api/health/ready", { headers: edge })).status, 404);
  const login = await call("/connexion", { headers: edge });
  record("sign-in page via the edge chain", login.status, 200, { hsts: login.headers.get("strict-transport-security") !== null });
  record("page without the edge proof is refused", (await call("/connexion")).status, 403);
  record("API without the edge proof is refused", (await call("/api/v1/me")).status, 403);
  record("internal client hop with a valid proof is refused", (await call("/api/v1/me", { headers: { "x-teka-edge-proof": proof, "x-forwarded-for": "172.30.10.5, 172.30.10.3" } })).status, 403);
  record("unauthenticated /me via the edge", (await call("/api/v1/me", { headers: edge })).status, 401);
  record("unauthenticated households via the edge", (await call("/api/v1/households", { headers: edge })).status, 401);
}

async function signupStage() {
  const body = JSON.stringify({ email: EMAIL, password: PASSWORD, consent: SIGN_UP_CONSENT });
  record("cross-origin sign-up is refused", (await call("/api/v1/auth/sign-up/email", { method: "POST", headers: { ...edge, ...jsonHeaders, origin: "https://evil.example", "sec-fetch-site": "cross-site" }, body })).status, [400, 401, 403]);
  record("sign-up through the edge chain", (await call("/api/v1/auth/sign-up/email", { method: "POST", headers: { ...edge, ...jsonHeaders }, body })).status, 200);
  // Email verification is required by V1: before it, sign-in must be refused (the verification mail cannot leave: no route out).
  const early = await call("/api/v1/auth/sign-in/email", { method: "POST", headers: { ...edge, ...jsonHeaders }, body: JSON.stringify({ email: EMAIL, password: PASSWORD }) });
  record("sign-in before email verification is refused", early.status, [401, 403]);
}

async function sessionStage() {
  const signIn = await call("/api/v1/auth/sign-in/email", { method: "POST", headers: { ...edge, ...jsonHeaders }, body: JSON.stringify({ email: EMAIL, password: PASSWORD }) });
  record("sign-in through the edge chain", signIn.status, 200, { sessionCookies: signIn.setCookie.length });
  const cookie = cookieHeader(signIn.setCookie);
  if (!cookie) {
    record("a session cookie was issued", 0, 1);
    return;
  }
  const me = await call("/api/v1/me", { headers: edge, cookie });
  record("profile (/api/v1/me) with the session", me.status, 200, { emailMatches: JSON.stringify(me.json ?? {}).includes(EMAIL) });
  record("profile with a tampered session is refused", (await call("/api/v1/me", { headers: edge, cookie: cookie.replace(/.$/, (c) => (c === "A" ? "B" : "A")) })).status, 401);
  record("profile with the session but no edge proof is refused", (await call("/api/v1/me", { cookie })).status, 403);

  const households = await call("/api/v1/households", { headers: edge, cookie });
  record("households list", households.status, 200, { items: Array.isArray(households.json?.items) ? households.json.items.length : null });
  const created = await call("/api/v1/households", { method: "POST", headers: { ...edge, ...jsonHeaders, "idempotency-key": randomUUID() }, cookie, body: JSON.stringify({ displayName: "Maison fictive (rollback)" }) });
  record("household creation", created.status, 201);
  const hid = created.json?.id;
  if (typeof hid !== "string") return;
  const child = await call(`/api/v1/households/${hid}/children`, { method: "POST", headers: { ...edge, ...jsonHeaders, "idempotency-key": randomUUID() }, cookie, body: JSON.stringify({ preferredName: "Enfant fictif", level: "PS", academicYear: "2026-2027" }) });
  record("child creation", child.status, 201);
  const childId = child.json?.child?.id;
  const list = await call(`/api/v1/households/${hid}/children`, { headers: edge, cookie });
  record("children list", list.status, 200, { items: Array.isArray(list.json?.items) ? list.json.items.length : null });
  if (typeof childId === "string") {
    const history = await call(`/api/v1/children/${childId}/sessions`, { headers: edge, cookie });
    record("child session history route", history.status, 200, { sessionsIsArray: Array.isArray(history.json?.sessions), totalRecords: history.json?.totalRecords ?? null });
  }
  record("another family's household is not visible (isolation)", (await call(`/api/v1/households/${FIXTURE_HOUSEHOLD}/children`, { headers: edge, cookie })).status, 404);
}

// Phase 06 (review R-13): the same synthetic adult signs in again AFTER the operator's V2 rows exist and reads what it created
// before (V1 allows one household per adult, so nothing is created here): profile, its household, its child, the history route.
async function revisitStage() {
  const signIn = await call("/api/v1/auth/sign-in/email", { method: "POST", headers: { ...edge, ...jsonHeaders }, body: JSON.stringify({ email: EMAIL, password: PASSWORD }) });
  record("sign-in again through the edge chain", signIn.status, 200);
  const cookie = cookieHeader(signIn.setCookie);
  if (!cookie) {
    record("a session cookie was issued", 0, 1);
    return;
  }
  record("profile (/api/v1/me) with the session", (await call("/api/v1/me", { headers: edge, cookie })).status, 200);
  const households = await call("/api/v1/households", { headers: edge, cookie });
  const items = Array.isArray(households.json?.items) ? households.json.items : [];
  record("households list still holds the household created before", households.status, 200, { items: items.length });
  record("exactly one household", items.length, 1);
  const hid = items[0]?.id;
  if (typeof hid !== "string") return;
  const list = await call(`/api/v1/households/${hid}/children`, { headers: edge, cookie });
  const kids = Array.isArray(list.json?.items) ? list.json.items : [];
  record("children list still holds the child created before", list.status, 200, { items: kids.length });
  record("exactly one child", kids.length, 1);
  const childId = kids[0]?.id;
  if (typeof childId === "string") {
    const history = await call(`/api/v1/children/${childId}/sessions`, { headers: edge, cookie });
    record("child session history route", history.status, 200, { sessionsIsArray: Array.isArray(history.json?.sessions) });
  }
  record("another family's household is not visible (isolation)", (await call(`/api/v1/households/${FIXTURE_HOUSEHOLD}/children`, { headers: edge, cookie })).status, 404);
}

// Phase 08 (R10): V1's family pages for the synthetic adult's household and child (status codes only).
async function pagesStage() {
  const signIn = await call("/api/v1/auth/sign-in/email", { method: "POST", headers: { ...edge, ...jsonHeaders }, body: JSON.stringify({ email: EMAIL, password: PASSWORD }) });
  record("sign-in through the edge chain", signIn.status, 200);
  const cookie = cookieHeader(signIn.setCookie);
  if (!cookie) {
    record("a session cookie was issued", 0, 1);
    return;
  }
  const households = await call("/api/v1/households", { headers: edge, cookie });
  const hid = Array.isArray(households.json?.items) ? households.json.items[0]?.id : undefined;
  const list = typeof hid === "string" ? await call(`/api/v1/households/${hid}/children`, { headers: edge, cookie }) : { json: null };
  const childId = Array.isArray(list.json?.items) ? list.json.items[0]?.id : undefined;
  record("the family's child is listed", typeof childId === "string" ? 1 : 0, 1);
  const pages = ["/app", "/app/aujourdhui", "/app/enfants", "/app/calendrier", "/app/foyer", "/app/compte"];
  if (typeof childId === "string") pages.push(`/app/enfants/${childId}`, `/app/enfants/${childId}/progression`);
  for (const p of pages) {
    const r = await call(p, { headers: edge, cookie });
    // A page may redirect within the family area (e.g. /app -> /app/aujourdhui); an error page or the sign-in page is a failure.
    const loc = r.headers.get("location") ?? "";
    record(`page ${p.replace(/[0-9a-f-]{36}/, "<child>")}`, r.status, [200, 307, 308], { toSignIn: loc.includes("/connexion") });
    if (loc.includes("/connexion")) record(`page ${p.replace(/[0-9a-f-]{36}/, "<child>")} does not send the signed-in adult to sign-in`, 0, 1);
  }
  record("page without the edge proof is refused", (await call("/app", { cookie })).status, 403);
}

const stage = process.argv[2];
if (stage === "edge") await edgeStage();
else if (stage === "signup") await signupStage();
else if (stage === "session") await sessionStage();
else if (stage === "revisit") await revisitStage();
else if (stage === "pages") await pagesStage();
else {
  console.error(JSON.stringify({ failed: true, code: "usage" }));
  process.exit(2);
}
const ok = checks.length > 0 && checks.every((c) => c.ok);
console.log(JSON.stringify({ stage, ok, checks }));
process.exit(ok ? 0 : 1);

/**
 * Workstream A (owner directive 2026-11-17, repeated sign-in during normal admin navigation): the validated return path,
 * the loopback host-alias rule and the source pins that keep the accepted session policy (8 h absolute, 30 min idle,
 * MFA, no keepalive) exactly as it was.
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { STAFF_SESSION_ABSOLUTE_MS } from "@/server/auth/auth";
import { ALIAS_QUERY_MAX_LENGTH, aliasQuery, loopbackAliasTarget } from "@/server/config/loopback-alias";
import { mfaStepPath, RETURN_MAX_LENGTH, safeReturnPath, signInPath } from "@/shared/return-to";

const ROOT = path.resolve(import.meta.dirname, "../..");
const read = (p: string) => readFileSync(path.join(ROOT, p), "utf8");
const REV = "/pedagogie/revision/0b6f1c1e-5a3b-4c2d-9e8f-123456789abc";

describe("safeReturnPath: same-origin editorial paths only", () => {
  it("accepts the editorial pages (path only)", () => {
    for (const p of ["/pedagogie", "/pedagogie/", `/pedagogie/paquet/TK-PKG-2026-10`, REV, `${REV}/lecon/PS/2026-10-01`]) {
      expect(safeReturnPath(p), p).toBe(p);
    }
  });
  it("refuses every other target", () => {
    const refused: unknown[] = [
      undefined, null, 1, ["/pedagogie"], "", "pedagogie", "/pedagogieX", "/app", "/app/compte", "/admin", "/api/v1/me", "/connexion",
      "//exemple.test/pedagogie", "https://exemple.test/pedagogie", "http:/pedagogie", "/\\exemple.test", "/pedagogie\\..\\api",
      "/pedagogie/../api/v1/me", "/pedagogie/./x", "/pedagogie/%2e%2e/api", "/pedagogie/%2F%2Fexemple.test", "/pedagogie//exemple.test",
      "/pedagogie#x", "/pedagogie?<script>", "/pedagogie?a=b c", "/pedagogie?x=%zz", "/pedagogie/\u0000", "/pedagogie/é", "javascript:alert(1)",
      `/pedagogie/${"a".repeat(RETURN_MAX_LENGTH)}`,
    ];
    for (const v of refused) expect(safeReturnPath(v), JSON.stringify(v)).toBeNull();
  });
  it("integration review: never carries a query string (refused whole, never truncated or echoed)", () => {
    for (const v of [`${REV}?onglet=resume&x=1`, "/pedagogie/x?q=%C3%A9", "/pedagogie?", "/pedagogie?retour=%2F%2Fexemple.test", "/pedagogie?etat=deconnecte"]) {
      expect(safeReturnPath(v), v).toBeNull();
      expect(signInPath("session-expiree", v), v).toBe("/connexion?etat=session-expiree");
      expect(mfaStepPath(v), v).toBe("/connexion/deux-etapes");
    }
  });
  it("builds the sign-in and MFA URLs with the encoded path, or the accepted URLs unchanged", () => {
    expect(signInPath("connexion-requise", null)).toBe("/connexion?etat=connexion-requise");
    expect(signInPath("session-expiree", undefined)).toBe("/connexion?etat=session-expiree");
    expect(signInPath("connexion-requise", "//exemple.test")).toBe("/connexion?etat=connexion-requise");
    expect(signInPath("session-expiree", `${REV}/lecon/GS/2026-10-02`)).toBe(`/connexion?etat=session-expiree&retour=${encodeURIComponent(`${REV}/lecon/GS/2026-10-02`)}`);
    expect(mfaStepPath(null)).toBe("/connexion/deux-etapes");
    expect(mfaStepPath("https://exemple.test")).toBe("/connexion/deux-etapes");
    expect(mfaStepPath("/pedagogie")).toBe("/connexion/deux-etapes?retour=%2Fpedagogie");
  });
});

describe("loopbackAliasTarget: the other loopback host name of the SAME local app only", () => {
  const app = (o: string) => ({ appUrl: new URL(o), appOrigin: new URL(o).origin });
  const local = app("http://localhost:3006");
  it("sends 127.0.0.1 / [::1] on the same port to the same path on APP_ORIGIN", () => {
    expect(loopbackAliasTarget("GET", "127.0.0.1:3006", "/pedagogie/paquet/TK-PKG-2026-10", local)?.href).toBe("http://localhost:3006/pedagogie/paquet/TK-PKG-2026-10");
    expect(loopbackAliasTarget("HEAD", "[::1]:3006", "/app/compte", local)?.href).toBe("http://localhost:3006/app/compte");
    expect(loopbackAliasTarget("GET", "localhost:3007", "/pedagogie", app("http://127.0.0.1:3007"))?.href).toBe("http://127.0.0.1:3007/pedagogie");
  });
  it("integration review: the target is APP_ORIGIN plus a shape-checked pathname, whatever path is passed", () => {
    // Inputs that `new URL(input, base)` would have resolved elsewhere or carried along: refused (null), never followed.
    const odd = ["//exemple.test/x", "/\\exemple.test", "\\\\exemple.test", "https://exemple.test/app", "app/compte", "", "/app?x=1", "/app#x", "/app/\u0000", "/app compte", `/${"a".repeat(3000)}`];
    for (const p of odd) {
      const t = loopbackAliasTarget("GET", "127.0.0.1:3006", p, local);
      expect(t, JSON.stringify(p)).toBeNull();
    }
    for (const p of ["/pedagogie/revision/x/lecon/PS/2026-10-01", "/app/enfants/abc/lecon/GS/2026-10-02", "/admin"]) {
      const t = loopbackAliasTarget("GET", "127.0.0.1:3006", p, local)!;
      expect(t.origin).toBe("http://localhost:3006");
      expect(t.pathname).toBe(p);
      expect(t.search).toBe("");
    }
  });
  it("never redirects the APP_ORIGIN host, another port, a non-loopback host, a public origin or a non-GET", () => {
    expect(loopbackAliasTarget("GET", "localhost:3006", "/pedagogie", local)).toBeNull();
    expect(loopbackAliasTarget("GET", "LOCALHOST:3006", "/pedagogie", local)).toBeNull();
    expect(loopbackAliasTarget("GET", "127.0.0.1:3007", "/pedagogie", local)).toBeNull();
    expect(loopbackAliasTarget("GET", "127.0.0.1:3000", "/pedagogie", local)).toBeNull();
    expect(loopbackAliasTarget("GET", "exemple.test:3006", "/pedagogie", local)).toBeNull();
    expect(loopbackAliasTarget("GET", "127.0.0.1", "/pedagogie", app("https://teka.exemple.test"))).toBeNull();
    expect(loopbackAliasTarget("POST", "127.0.0.1:3006", "/pedagogie", local)).toBeNull();
    expect(loopbackAliasTarget("GET", null, "/pedagogie", local)).toBeNull();
    expect(loopbackAliasTarget("GET", "127.0.0.1:3006", "//exemple.test/x", local)).toBeNull();
    expect(loopbackAliasTarget("GET", "bad host", "/pedagogie", local)).toBeNull();
  });
  it("integration review 11:14: the SAME page's own query is kept on the fixed-origin alias target (family pages rely on it)", () => {
    const foyer = "0b6f1c1e-5a3b-4c2d-9e8f-123456789abc";
    const cases: [string, string][] = [
      ["au=2026-10-22", "?au=2026-10-22"],
      [`foyer=${foyer}`, `?foyer=${foyer}`],
      ["au=2026-10-22&_rsc=abc12", "?au=2026-10-22"],
      ["_rsc=abc12", ""],
      ["", ""],
      ["q=a b&x=%C3%A9", "?q=a+b&x=%C3%A9"],
    ];
    for (const [input, want] of cases) expect(aliasQuery(new URLSearchParams(input)), input).toBe(want);
    // Oversized: dropped whole, never truncated.
    expect(aliasQuery(new URLSearchParams(`x=${"a".repeat(ALIAS_QUERY_MAX_LENGTH)}`))).toBe("");
    // Assigned to the fixed target (as the proxy does), a hostile query can never change the origin or the path.
    for (const input of ["next=//exemple.test/x", "a=https://exemple.test/", "%2F%2Fexemple.test=1", "x=/../api&y=\\\\exemple.test"]) {
      const t = loopbackAliasTarget("GET", "127.0.0.1:3006", "/app/compte", local)!;
      t.search = aliasQuery(new URLSearchParams(input));
      expect(t.origin, input).toBe("http://localhost:3006");
      expect(t.pathname, input).toBe("/app/compte");
      expect(t.hash, input).toBe("");
    }
    const t = loopbackAliasTarget("GET", "127.0.0.1:3006", "/app/enfants/abc/progression", local)!;
    t.search = aliasQuery(new URLSearchParams("au=2026-10-22"));
    expect(t.href).toBe("http://localhost:3006/app/enfants/abc/progression?au=2026-10-22");
  });
});

describe("source pins: the session policy and its boundaries are unchanged", () => {
  it("keeps 8 h absolute and 30 min idle in the one SQL check-and-touch, before the touch", () => {
    expect(STAFF_SESSION_ABSOLUTE_MS).toBe(8 * 60 * 60 * 1000);
    const actor = read("src/server/actor/actor.ts");
    expect(actor).toContain("and teka_last_activity_at > statement_timestamp() - interval '30 minutes'");
    expect(actor).toContain("and statement_timestamp() < teka_authenticated_at + interval '8 hours'");
    expect(actor).toContain("disableCookieCache: true, disableRefresh: true");
  });
  it("adds no keepalive, polling or storage of session material in the changed client code", () => {
    for (const f of ["src/components/forms/LoginForm.tsx", "src/components/mfa/MfaFlow.tsx", "src/components/editorial/action.ts", "src/shared/return-to.ts"]) {
      const src = read(f);
      expect(src, f).not.toMatch(/setInterval\(|localStorage|sessionStorage|sendBeacon|keepalive/);
    }
  });
  it("the proxy sets the return header itself (a client-sent one is removed) and redirects aliases before any session lookup", () => {
    const proxy = read("src/proxy.ts");
    expect(proxy).toMatch(/forwarded\.delete\(RETURN_HEADER\)/);
    expect(proxy.indexOf("loopbackAliasTarget(")).toBeLessThan(proxy.indexOf("resolveIdentity(getAuth()"));
    // Other areas keep their accepted sign-in URL exactly.
    expect(proxy).toContain(': "/connexion?etat=connexion-requise"');
    // Pathname only into the alias helper and the return path; the alias target then gets the SAME page's re-serialised
    // query (never the return path, never /connexion).
    expect(proxy).toContain("loopbackAliasTarget(request.method, request.headers.get(\"host\"), path, env)");
    expect(proxy).toContain("alias.search = aliasQuery(request.nextUrl.searchParams);");
    expect(proxy).toContain('safeReturnPath(path)');
    expect(proxy).not.toMatch(/navLog\([^)]*search/);
    expect(read("src/components/editorial/action.ts")).toContain('signInPath("session-expiree", window.location.pathname)');
  });
  it("integration review: the public sign-in pages perform no session lookup (no idle touch, no idle-only deletion, no keepalive)", () => {
    for (const f of ["src/app/(public)/connexion/page.tsx", "src/app/(public)/connexion/deux-etapes/page.tsx", "src/components/forms/LoginForm.tsx"]) {
      const src = read(f);
      expect(src, f).not.toMatch(/getPageResolution|resolveIdentity|evaluateSession|getPageActor|headers\(\)|cookies\(\)/);
      // No protected continuation (and so no protected prefetch) from the sign-in pages themselves.
      expect(src, f).not.toMatch(/href="\/(app|bienvenue|admin|pedagogie)/);
    }
    // The public shell (layout of every public page) reads the status in "public_status" mode; used nowhere else.
    const shell = read("src/components/shell/PublicShell.tsx");
    expect(shell).toContain("getPublicSignInStatus()");
    expect(shell).not.toContain("getPageResolution");
    // Its protected « Mon espace » continuation is never prefetched (a prefetch would run the authorising check-and-touch).
    expect(shell).toContain('<Link className="btn btn-secondary" href="/app" prefetch={false}>');
    expect(shell.match(/href="\/(app|bienvenue|admin|pedagogie)[^"]*"/g)).toEqual(['href="/app"']);
    expect(read("src/server/pages/actor.ts")).toContain('{ refresh: false, mode: "public_status" }');
    for (const f of ["src/proxy.ts", "src/server/pages/editorial.ts", "src/server/http/route.ts", "src/server/account/http.ts", "src/components/shell/StaffAreaDenied.tsx"]) {
      expect(read(f), f).not.toMatch(/mode: "public_status"|getPublicSignInStatus/);
    }
    // The old, inaccurate name is gone: the combined reader is not claimed to be write-free.
    for (const f of ["src/server/actor/actor.ts", "src/server/pages/actor.ts", "src/components/shell/PublicShell.tsx"]) {
      expect(read(f), f).not.toMatch(/read_only|READ-ONLY|Read only/);
    }
    // The proxy resolves a session only for the protected areas: /connexion is in none of them.
    const proxy = read("src/proxy.ts");
    expect(proxy).toContain('const FAMILY_PREFIXES = ["/app", "/bienvenue"];');
    expect(proxy).toMatch(/\["\/admin", "admin"\],\s*\["\/pedagogie", "pedagogie"\],\s*\];/);
  });
});

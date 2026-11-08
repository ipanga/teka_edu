/**
 * Phase 3D.1 French templates (pure renderer): every kind in local AND production mode, HTML
 * + plaintext parity, same-origin links only, escaping, no local URL or disclaimer in
 * production, lifetimes from the authoritative constants, determinism. Synthetic values come
 * from tests/support/mail-fixtures.ts.
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { RESET_EXPIRES_IN_SECONDS, VERIFICATION_EXPIRES_IN_SECONDS } from "@/server/auth/auth";
import { SECURITY_NOTICE_KINDS as REEXPORTED } from "@/server/auth/mailer";
import { INVITATION_VALIDITY_DAYS, MAIL_TEMPLATE_VERSION, NOTICES, SECURITY_NOTICE_KINDS, type MailMessage } from "@/server/mail/catalog";
import { durationFr, LOCAL_FOOTER, MailRenderError, PRODUCTION_FOOTER, PRODUCTION_IGNORE_LINE, renderMail, type RenderContext } from "@/server/mail/templates";
import { fictionalAddress, fictionalLink, LOCAL_ORIGIN, PRODUCTION_ORIGIN } from "../support/mail-fixtures";

const LOCAL: RenderContext = { origin: LOCAL_ORIGIN, mode: "local" };
const PROD: RenderContext = { origin: PRODUCTION_ORIGIN, mode: "production" };
/** French typography of the accepted Phase 3A text: narrow no-break space before the colon. */
const NNBSP = " ";

function messages(origin: string): MailMessage[] {
  const to = fictionalAddress();
  return [
    { kind: "verification", to, url: fictionalLink(origin, "verification") },
    { kind: "password_reset", to, url: fictionalLink(origin, "password_reset") },
    { kind: "invitation", to, url: fictionalLink(origin, "invitation") },
    { kind: "password_changed", to },
    ...SECURITY_NOTICE_KINDS.map((notice) => ({ kind: "security_notice" as const, to, notice })),
  ];
}

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
const urls = (s: string) => [...s.matchAll(/https?:\/\/[^\s"'<>]+/g)].map((m) => m[0]);

describe("every kind renders in both modes", () => {
  for (const ctx of [LOCAL, PROD]) {
    for (const m of messages(ctx.origin)) {
      const label = m.kind === "security_notice" ? `${m.kind}:${m.notice}` : m.kind;
      it(`${label} (${ctx.mode}): French subject, lang=fr, mobile layout, plaintext and HTML parity`, () => {
        const r = renderMail(m, ctx);
        expect(r.templateVersion).toBe(MAIL_TEMPLATE_VERSION);
        expect(r.subject.length).toBeGreaterThan(10);
        expect(r.html.startsWith("<!doctype html>")).toBe(true);
        expect(r.html).toContain('<html lang="fr">');
        expect(r.html).toContain('name="viewport"');
        expect(r.html).toContain("max-width:560px");
        expect(r.html).not.toMatch(/<img|<script|<link |@import|url\(/i);
        // Every plaintext line of substance is in the HTML too (escaped).
        const lines = r.text.split("\n").filter((l) => l.length > 0 && !/https?:\/\//.test(l));
        for (const l of lines) expect([l.slice(0, 30), r.html.includes(esc(l))]).toEqual([l.slice(0, 30), true]);
        // The recipient is a transport field, never part of the content.
        expect(r.text.includes(m.to) || r.html.includes(m.to)).toBe(false);
        // Only same-origin links.
        for (const u of [...urls(r.text), ...urls(r.html)]) expect(new URL(u.replace(/&amp;/g, "&")).origin).toBe(ctx.origin);
        if ("url" in m) {
          expect(r.text.includes(`${NNBSP}: ${m.url}`)).toBe(true);
          expect(r.html.includes(`href="${esc(m.url)}"`)).toBe(true);
        } else {
          expect(urls(r.text)).toEqual([]);
          expect(urls(r.html)).toEqual([]);
        }
        if (ctx.mode === "local") {
          expect(r.text).toContain(LOCAL_FOOTER);
          expect(r.html).toContain(esc(LOCAL_FOOTER));
        } else {
          for (const re of [/localhost/i, /127\.0\.0\.1/, /\[::1\]/, /\.test\b/, /http:\/\//, /développement/i, /boîte de test/i, /mailpit/i]) {
            expect([String(re), re.test(r.text) || re.test(r.html) || re.test(r.subject)]).toEqual([String(re), false]);
          }
          expect(r.text).toContain(PRODUCTION_FOOTER);
          expect(r.text.includes(PRODUCTION_IGNORE_LINE)).toBe("url" in m);
        }
      });
    }
  }

  it("is deterministic (the outbox re-renders and compares digests)", () => {
    for (const m of messages(PRODUCTION_ORIGIN)) expect(renderMail(m, PROD)).toEqual(renderMail(m, PROD));
  });
});

describe("links and origins", () => {
  it("refuses a link outside the application origin, with userinfo, or on another scheme", () => {
    const to = fictionalAddress();
    for (const url of ["https://evil.example/x", "http://localhost:3000/x", `${LOCAL_ORIGIN.replace("http://", "http://user:pw@")}/x`, "javascript:alert(1)", "not a url"]) {
      expect(() => renderMail({ kind: "verification", to, url }, LOCAL)).toThrow(MailRenderError);
    }
    // Production: HTTPS on the production origin only.
    expect(() => renderMail({ kind: "verification", to, url: fictionalLink(LOCAL_ORIGIN, "verification") }, PROD)).toThrow(MailRenderError);
  });

  it("refuses a production context on plain HTTP, a loopback host or a non-bare origin", () => {
    const to = fictionalAddress();
    for (const origin of ["http://edu.tootiye.com", "https://localhost", "https://127.0.0.1", `${PRODUCTION_ORIGIN}/`, `${PRODUCTION_ORIGIN}/x`]) {
      expect(() => renderMail({ kind: "password_changed", to }, { origin, mode: "production" })).toThrow(MailRenderError);
    }
  });

  it("escapes the link in HTML (quotes, angle brackets, ampersands) and keeps it exact in plaintext", () => {
    const to = fictionalAddress();
    const url = `${LOCAL_ORIGIN}/api/v1/auth/verify-email?token=a"><script>x</script>&b='c'`;
    const r = renderMail({ kind: "verification", to, url }, LOCAL);
    expect(r.html).not.toContain("<script>");
    expect(r.html).toContain("&quot;&gt;&lt;script&gt;");
    expect(r.html).toContain("&amp;b=&#39;c&#39;");
    expect(r.text).toContain(url);
  });
});

describe("catalogue and lifetimes", () => {
  it("states the authoritative lifetimes (24 h, 30 min, 7 days) and the invitation constant matches migration 0006", () => {
    expect(durationFr(VERIFICATION_EXPIRES_IN_SECONDS)).toBe("24 heures");
    expect(durationFr(RESET_EXPIRES_IN_SECONDS)).toBe("30 minutes");
    expect(durationFr(INVITATION_VALIDITY_DAYS * 86_400)).toBe("7 jours");
    const sql = readFileSync(path.resolve(import.meta.dirname, "../../src/server/db/migrations/0006_invitation_rls_context_and_grants.sql"), "utf8");
    expect(sql).toContain(`interval '${INVITATION_VALIDITY_DAYS} days'`);
    const to = fictionalAddress();
    expect(renderMail({ kind: "verification", to, url: fictionalLink(LOCAL_ORIGIN, "verification") }, LOCAL).text).toContain("valable 24 heures et ne sert qu’une fois");
    expect(renderMail({ kind: "password_reset", to, url: fictionalLink(LOCAL_ORIGIN, "password_reset") }, LOCAL).text).toContain("valable 30 minutes et ne sert qu’une fois");
    expect(renderMail({ kind: "invitation", to, url: fictionalLink(LOCAL_ORIGIN, "invitation") }, LOCAL).text).toContain("valable 7 jours et ne sert qu’à cette adresse");
  });

  it("keeps the seven accepted notice kinds (re-exported unchanged by auth/mailer) and their accepted subjects", () => {
    expect(REEXPORTED).toBe(SECURITY_NOTICE_KINDS);
    expect([...SECURITY_NOTICE_KINDS]).toEqual(["sessions_revoked", "mfa_enrolled", "mfa_replaced", "recovery_code_used", "recovery_codes_regenerated", "mfa_recovery_requested", "mfa_replacement_authorized"]);
    for (const k of SECURITY_NOTICE_KINDS) {
      const r = renderMail({ kind: "security_notice", to: fictionalAddress(), notice: k }, PROD);
      expect(r.subject).toBe(NOTICES[k].subject);
      // No link, code, key, token or device detail in a notice.
      expect(urls(r.text)).toEqual([]);
      expect(r.text).not.toMatch(/\b\d{6}\b/);
      expect(r.text).not.toMatch(/\b[A-Z2-7]{16,}\b/);
      expect(r.text).not.toMatch(/jeton|token/i);
    }
  });

  it("the invitation names no child, household label or inviter and keeps the accepted subjects of every token mail", () => {
    const to = fictionalAddress();
    const inv = renderMail({ kind: "invitation", to, url: fictionalLink(PRODUCTION_ORIGIN, "invitation") }, PROD);
    expect(inv.subject).toBe("Invitation à rejoindre un foyer sur Teka Edu");
    expect(inv.text).toContain("Un adulte vous invite à rejoindre son foyer sur Teka Edu");
    expect(renderMail({ kind: "verification", to, url: fictionalLink(PRODUCTION_ORIGIN, "verification") }, PROD).subject).toBe("Confirmez votre adresse e-mail");
    expect(renderMail({ kind: "password_reset", to, url: fictionalLink(PRODUCTION_ORIGIN, "password_reset") }, PROD).subject).toBe("Réinitialiser votre mot de passe");
    expect(renderMail({ kind: "password_changed", to }, PROD).subject).toBe("Votre mot de passe a été modifié");
  });

  it("the template version has the shape the outbox CHECK accepts", () => {
    expect(MAIL_TEMPLATE_VERSION).toMatch(/^teka-mail-v[1-9][0-9]{0,3}$/);
  });
});

describe("Phase 4 A2: the mfa_recovery_requested notice is truthful (Root M1/M2)", () => {
  const DENIED = "Aucun accès n’a été accordé par cette demande.";
  const NO_REPLACEMENT = "Une demande seule ne permet pas de remplacer votre second facteur.";
  const REQUESTED = "Une connexion à votre compte Teka Edu a demandé un accès sans l’application d’authentification.";
  const CHANGE_PASSWORD = "Si vous n’êtes pas à l’origine de cette demande, changez votre mot de passe.";
  /** Wording of the former (teka-mail-v1) clause and of any operator / support / reset promise. */
  const FALSE_PROMISES = [/vérification d’identité/i, /vérification d'identité/i, /identit/i, /responsable du projet/i, /compte du personnel/i, /le remplacement exige/i, /support/i, /assistance/i, /réinitialis/i, /débloqu/i, /contactez/i];

  it("bumped the rendered-template version to teka-mail-v2 for this content change", () => {
    expect(MAIL_TEMPLATE_VERSION).toBe("teka-mail-v2");
  });

  it("the catalogue paragraphs: denial notice, no operator / identity-verification promise, compromise guidance kept", () => {
    const n = NOTICES.mfa_recovery_requested;
    expect(n.subject).toBe("Demande d’accès sans application d’authentification");
    expect(n.paragraphs).toEqual([`${REQUESTED} ${DENIED} ${NO_REPLACEMENT}`, CHANGE_PASSWORD]);
    for (const re of FALSE_PROMISES) expect([String(re), n.paragraphs.some((p) => re.test(p))]).toEqual([String(re), false]);
  });

  for (const ctx of [LOCAL, PROD]) {
    it(`renders the new text in French plaintext AND HTML (${ctx.mode}), with no false promise, link, code or token`, () => {
      const r = renderMail({ kind: "security_notice", to: fictionalAddress(), notice: "mfa_recovery_requested" }, ctx);
      expect(r.templateVersion).toBe("teka-mail-v2");
      for (const s of [REQUESTED, DENIED, NO_REPLACEMENT, CHANGE_PASSWORD]) {
        expect([s.slice(0, 30), r.text.includes(s), r.html.includes(esc(s))]).toEqual([s.slice(0, 30), true, true]);
      }
      // The preheader (first paragraph) carries the denial too.
      expect(r.html).toContain(`<div style="display:none;max-height:0;overflow:hidden;opacity:0">${esc(`${REQUESTED} ${DENIED} ${NO_REPLACEMENT}`)}</div>`);
      // Body only: the production footer's neutral "adressez-vous au responsable du projet" is not part of the notice.
      const footer = ctx.mode === "local" ? LOCAL_FOOTER : PRODUCTION_FOOTER;
      const textBody = r.text.slice(0, r.text.indexOf(footer));
      const htmlBody = r.html.slice(0, r.html.indexOf(esc(footer)));
      expect(textBody.length).toBeGreaterThan(0);
      expect(htmlBody.length).toBeGreaterThan(0);
      for (const re of FALSE_PROMISES) expect([String(re), re.test(textBody), re.test(htmlBody)]).toEqual([String(re), false, false]);
      expect(urls(r.text)).toEqual([]);
      expect(urls(r.html)).toEqual([]);
      expect(r.text).not.toMatch(/\b\d{6}\b/);
      expect(r.text).not.toMatch(/\b[a-z0-9]{5}-[a-z0-9]{5}\b/i);
      expect(r.text).not.toMatch(/\b[0-9a-f]{32,}\b/i);
      expect(r.text).not.toMatch(/jeton|token|teka-rc2/i);
    });
  }
});

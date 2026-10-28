/**
 * Phase 3D.1 pure French renderer (no I/O, no clock, no randomness): the same message and
 * context always produce the same subject, plaintext and HTML, so a staged outbox job can be
 * re-rendered and compared byte for byte with what was bound at staging (outbox.ts).
 *
 * - Mobile-first single-column table layout (max 560 px), system fonts, Direction A colours
 *   with AA contrast, lang="fr", a preheader, descriptive link text plus the visible URL, no
 *   remote image, no tracking pixel.
 * - Links: only the configured application origin, never userinfo; in production HTTPS only.
 * - "local" mode keeps the accepted local-inbox disclaimer. "production" mode has none and a
 *   post-render check refuses any loopback, .test, plain-HTTP or development wording.
 * - No child name, household label, inviter, membership detail, MFA secret, recovery code,
 *   credential or observation is ever an input of this module: the inputs are the catalogue
 *   kind, the recipient (used by the transport only) and the one action link.
 * - No Reply-To and no invented contact address (Root Q3/Q4): neutral project wording.
 */
import { RESET_EXPIRES_IN_SECONDS, VERIFICATION_EXPIRES_IN_SECONDS } from "../auth/auth";
import { INVITATION_VALIDITY_DAYS, MAIL_TEMPLATE_VERSION, NOTICES, type MailMessage } from "./catalog";

export type RenderMode = "local" | "production";
export type RenderContext = { origin: string; mode: RenderMode };
export type RenderedMail = { subject: string; text: string; html: string; templateVersion: typeof MAIL_TEMPLATE_VERSION };

export class MailRenderError extends Error {
  constructor(readonly code: "link_origin" | "origin_invalid" | "production_content") {
    super(`mail rendering refused (${code})`);
    this.name = "MailRenderError";
  }
}

export const LOCAL_FOOTER = "Message envoyé par l’environnement local de développement de Teka Edu (boîte de test). Si vous n’êtes pas à l’origine de cette demande, ignorez ce message.";
export const PRODUCTION_FOOTER = "Message automatique de Teka Edu, envoyé à la suite d’une action liée à votre compte. Merci de ne pas répondre à cet e-mail : pour toute question, adressez-vous au responsable du projet Teka Edu.";
export const PRODUCTION_IGNORE_LINE = "Si vous n’êtes pas à l’origine de cette demande, ignorez ce message.";

/** Words and hosts that must never appear in a production rendering. */
const PRODUCTION_FORBIDDEN = [/localhost/i, /127\.0\.0\.1/, /\[::1\]/, /\.test\b/i, /http:\/\//i, /développement/i, /boîte de test/i, /mailpit/i];
const LOOPBACK = new Set(["localhost", "127.0.0.1", "[::1]"]);

/** "24 heures", "30 minutes", "7 jours" from a lifetime in seconds. */
export function durationFr(seconds: number): string {
  if (seconds % 86_400 === 0 && seconds >= 2 * 86_400) return `${seconds / 86_400} jours`;
  if (seconds % 3600 === 0) return seconds === 3600 ? "1 heure" : `${seconds / 3600} heures`;
  const minutes = Math.round(seconds / 60);
  return minutes === 1 ? "1 minute" : `${minutes} minutes`;
}

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");

function checkOrigin(ctx: RenderContext): URL {
  let u: URL;
  try {
    u = new URL(ctx.origin);
  } catch {
    throw new MailRenderError("origin_invalid");
  }
  if (u.origin !== ctx.origin || u.username || u.password) throw new MailRenderError("origin_invalid");
  if (ctx.mode === "production" && (u.protocol !== "https:" || LOOPBACK.has(u.hostname))) throw new MailRenderError("origin_invalid");
  return u;
}

/** Only same-origin links without userinfo are ever e-mailed. */
function checkLink(url: string, ctx: RenderContext): string {
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    throw new MailRenderError("link_origin");
  }
  if (u.origin !== ctx.origin || u.username || u.password) throw new MailRenderError("link_origin");
  return url;
}

type Body = { subject: string; title: string; paragraphs: string[]; action?: { label: string; url: string }; tokenBearing: boolean };

function body(message: MailMessage, ctx: RenderContext): Body {
  switch (message.kind) {
    case "verification":
      return {
        subject: "Confirmez votre adresse e-mail",
        title: "Confirmez votre adresse e-mail",
        paragraphs: [
          "Bienvenue sur Teka Edu. Pour activer votre compte parent, confirmez votre adresse e-mail.",
          `Ce lien est valable ${durationFr(VERIFICATION_EXPIRES_IN_SECONDS)} et ne sert qu’une fois.`,
        ],
        action: { label: "Confirmer mon adresse", url: checkLink(message.url, ctx) },
        tokenBearing: true,
      };
    case "password_reset":
      return {
        subject: "Réinitialiser votre mot de passe",
        title: "Réinitialiser votre mot de passe",
        paragraphs: [
          "Vous avez demandé à choisir un nouveau mot de passe pour votre compte Teka Edu.",
          `Ce lien est valable ${durationFr(RESET_EXPIRES_IN_SECONDS)} et ne sert qu’une fois. Après le changement, toutes vos sessions seront fermées.`,
        ],
        action: { label: "Choisir un nouveau mot de passe", url: checkLink(message.url, ctx) },
        tokenBearing: true,
      };
    case "invitation":
      return {
        subject: "Invitation à rejoindre un foyer sur Teka Edu",
        title: "Vous êtes invité·e à rejoindre un foyer",
        paragraphs: [
          "Un adulte vous invite à rejoindre son foyer sur Teka Edu, avec votre propre compte.",
          "Pour voir ce qui vous est proposé et répondre, ouvrez le lien puis connectez-vous (ou créez un compte) avec cette adresse e-mail, confirmée. Aucun détail n’est affiché avant.",
          `Ce lien est valable ${durationFr(INVITATION_VALIDITY_DAYS * 86_400)} et ne sert qu’à cette adresse. Si vous ne connaissez pas l’expéditeur, ignorez ce message.`,
        ],
        action: { label: "Ouvrir l’invitation", url: checkLink(message.url, ctx) },
        tokenBearing: true,
      };
    case "password_changed":
      return {
        subject: "Votre mot de passe a été modifié",
        title: "Votre mot de passe a été modifié",
        paragraphs: [
          "Le mot de passe de votre compte Teka Edu vient d’être modifié. Toutes vos sessions ont été fermées.",
          "Si vous n’êtes pas à l’origine de ce changement, demandez immédiatement un nouveau lien de réinitialisation.",
        ],
        tokenBearing: false,
      };
    case "security_notice": {
      const n = NOTICES[message.notice];
      return { subject: n.subject, title: n.subject, paragraphs: n.paragraphs, tokenBearing: false };
    }
  }
}

function footerLines(b: Body, mode: RenderMode): string[] {
  if (mode === "local") return [LOCAL_FOOTER];
  return b.tokenBearing ? [PRODUCTION_IGNORE_LINE, PRODUCTION_FOOTER] : [PRODUCTION_FOOTER];
}

export function renderMail(message: MailMessage, ctx: RenderContext): RenderedMail {
  checkOrigin(ctx);
  const b = body(message, ctx);
  const footer = footerLines(b, ctx.mode);
  const text = [b.title, "", ...b.paragraphs, ...(b.action ? ["", `${b.action.label} : ${b.action.url}`] : []), "", ...footer, "", "Teka Edu"].join("\n");
  const p = (s: string) => `<p style="font-size:16px;line-height:1.55;margin:0 0 12px;color:#203C35">${esc(s)}</p>`;
  const action = b.action
    ? `<table role="presentation" cellpadding="0" cellspacing="0" style="margin:22px 0 10px"><tr><td style="border-radius:12px;background:#254F43">` +
      `<a href="${esc(b.action.url)}" style="display:inline-block;padding:12px 20px;color:#FFFFFF;text-decoration:none;font-weight:600;font-size:16px;border-radius:12px">${esc(b.action.label)}</a>` +
      `</td></tr></table>\n<p style="font-size:14px;line-height:1.5;margin:0 0 12px;color:#4A5751;word-break:break-all">${esc(b.action.label)} : <a href="${esc(b.action.url)}" style="color:#254F43">${esc(b.action.url)}</a></p>`
    : "";
  const html = `<!doctype html>
<html lang="fr">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="color-scheme" content="light"><title>${esc(b.subject)}</title></head>
<body style="margin:0;padding:0;background:#FAF8F2;color:#203C35;font-family:system-ui,-apple-system,'Segoe UI',Roboto,sans-serif">
<div style="display:none;max-height:0;overflow:hidden;opacity:0">${esc(b.paragraphs[0] ?? b.title)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#FAF8F2"><tr><td align="center" style="padding:24px 12px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:#FFFFFF;border:1px solid #E4DED0;border-radius:16px"><tr><td style="padding:28px 22px">
<p style="font-family:Georgia,serif;font-size:22px;margin:0 0 18px;color:#254F43">Teka Edu</p>
<h1 style="font-family:Georgia,serif;font-weight:500;font-size:24px;line-height:1.3;margin:0 0 14px;color:#203C35">${esc(b.title)}</h1>
${b.paragraphs.map(p).join("\n")}
${action}
${footer.map((f) => `<p style="font-size:13px;line-height:1.5;margin:18px 0 0;color:#4A5751">${esc(f)}</p>`).join("\n")}
</td></tr></table>
</td></tr></table>
</body>
</html>`;
  if (ctx.mode === "production" && PRODUCTION_FORBIDDEN.some((re) => re.test(text) || re.test(html) || re.test(b.subject))) {
    throw new MailRenderError("production_content");
  }
  return { subject: b.subject, text, html, templateVersion: MAIL_TEMPLATE_VERSION };
}

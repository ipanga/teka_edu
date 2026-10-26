/**
 * Transactional e-mail for Phase 3A: delivered ONLY to the local test inbox (Mailpit).
 * The SMTP destination is guarded (assertLocalSmtp); there is no external relay.
 * Links and tokens are never logged; failures are logged without content.
 */
import nodemailer, { type Transporter } from "nodemailer";
import { assertLocalSmtp } from "../config/local-guards";

export type Mailer = {
  sendVerification(to: string, url: string): Promise<void>;
  sendPasswordReset(to: string, url: string): Promise<void>;
  sendPasswordChanged(to: string): Promise<void>;
  /**
   * Phase 3B.2 caregiver invitation. The link carries the token in its FRAGMENT. The
   * message names no child, no household label and no inviter address: a mistyped or
   * intercepted address learns nothing about the family.
   */
  sendInvitation(to: string, url: string): Promise<void>;
};

type MailerConfig = { host: string; port: number; from: string; appOrigin: string };

function layout(title: string, paragraphs: string[], action?: { label: string; url: string }): { text: string; html: string } {
  const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  const text = [title, "", ...paragraphs, ...(action ? ["", `${action.label} : ${action.url}`] : []), "", "Teka Edu"].join("\n");
  const html = `<!doctype html><html lang="fr"><body style="margin:0;background:#FAF8F2;color:#203C35;font-family:system-ui,sans-serif">
<div style="max-width:560px;margin:0 auto;padding:28px 20px">
<p style="font-family:Georgia,serif;font-size:22px;margin:0 0 18px;color:#254F43">Teka Edu</p>
<h1 style="font-family:Georgia,serif;font-weight:500;font-size:26px;margin:0 0 14px">${esc(title)}</h1>
${paragraphs.map((p) => `<p style="font-size:16px;line-height:1.55;margin:0 0 12px">${esc(p)}</p>`).join("\n")}
${action ? `<p style="margin:22px 0"><a href="${esc(action.url)}" style="display:inline-block;background:#254F43;color:#fff;text-decoration:none;font-weight:600;padding:12px 20px;border-radius:12px">${esc(action.label)}</a></p><p style="font-size:14px;color:#5B6862;word-break:break-all">${esc(action.url)}</p>` : ""}
<p style="font-size:13px;color:#5B6862;margin-top:24px">Message envoyé par l’environnement local de développement de Teka Edu (boîte de test). Si vous n’êtes pas à l’origine de cette demande, ignorez ce message.</p>
</div></body></html>`;
  return { text, html };
}

export function createMailer(cfg: MailerConfig): Mailer {
  assertLocalSmtp(cfg.host, cfg.port);
  let transport: Transporter | undefined;
  const getTransport = () =>
    (transport ??= nodemailer.createTransport({
      host: cfg.host,
      port: cfg.port,
      secure: false,
      ignoreTLS: true,
      logger: false,
      debug: false,
    }));

  /** Only same-origin links are ever e-mailed. */
  const assertLink = (url: string) => {
    if (new URL(url).origin !== cfg.appOrigin) throw new Error("Refusing to e-mail a link outside the application origin");
  };

  const send = async (to: string, subject: string, body: { text: string; html: string }) => {
    try {
      await getTransport().sendMail({ from: cfg.from, to, subject, text: body.text, html: body.html });
    } catch {
      console.error(`[mail] delivery to the local test inbox failed (${subject})`);
      throw new Error("mail_delivery_failed");
    }
  };

  return {
    async sendVerification(to, url) {
      assertLink(url);
      await send(
        to,
        "Confirmez votre adresse e-mail",
        layout(
          "Confirmez votre adresse e-mail",
          [
            "Bienvenue sur Teka Edu. Pour activer votre compte parent, confirmez votre adresse e-mail.",
            "Ce lien est valable 24 heures et ne sert qu’une fois.",
          ],
          { label: "Confirmer mon adresse", url },
        ),
      );
    },
    async sendPasswordReset(to, url) {
      assertLink(url);
      await send(
        to,
        "Réinitialiser votre mot de passe",
        layout(
          "Réinitialiser votre mot de passe",
          [
            "Vous avez demandé à choisir un nouveau mot de passe pour votre compte Teka Edu.",
            "Ce lien est valable 30 minutes et ne sert qu’une fois. Après le changement, toutes vos sessions seront fermées.",
          ],
          { label: "Choisir un nouveau mot de passe", url },
        ),
      );
    },
    async sendPasswordChanged(to) {
      await send(
        to,
        "Votre mot de passe a été modifié",
        layout("Votre mot de passe a été modifié", [
          "Le mot de passe de votre compte Teka Edu vient d’être modifié. Toutes vos sessions ont été fermées.",
          "Si vous n’êtes pas à l’origine de ce changement, demandez immédiatement un nouveau lien de réinitialisation.",
        ]),
      );
    },
    async sendInvitation(to, url) {
      assertLink(url);
      await send(
        to,
        "Invitation à rejoindre un foyer sur Teka Edu",
        layout(
          "Vous êtes invité·e à rejoindre un foyer",
          [
            "Un adulte vous invite à rejoindre son foyer sur Teka Edu, avec votre propre compte.",
            "Pour voir ce qui vous est proposé et répondre, ouvrez le lien puis connectez-vous (ou créez un compte) avec cette adresse e-mail, confirmée. Aucun détail n’est affiché avant.",
            "Ce lien est valable 7 jours et ne sert qu’à cette adresse. Si vous ne connaissez pas l’expéditeur, ignorez ce message.",
          ],
          { label: "Ouvrir l’invitation", url },
        ),
      );
    },
  };
}

/**
 * Phase 3D.1 closed catalogue of transactional messages (pure data, no I/O).
 *
 * - Token-bearing kinds (verification, password_reset, invitation) carry a one-time link: they
 *   are rendered and sent from MEMORY after COMMIT only; their link, token, address or body is
 *   never persisted, encrypted or not (the user-initiated flows are their recovery).
 * - Token-free kinds (password_changed, security_notice) carry no link, code, key, token or
 *   device detail: they are the only kinds that may be staged durably in the outbox
 *   (migration 0016) inside the business transaction that caused them.
 * The French wording of every security notice is the accepted Phase 3B.3 text, EXCEPT
 * mfa_recovery_requested (Phase 4 A2, Root M1): its former staff clause promised an identity
 * verification by the project lead that the owner-approved A2 policy does not offer, so it now
 * states only what happened (a request was refused, no access was granted, a request alone
 * cannot replace the second factor). That change is why MAIL_TEMPLATE_VERSION is teka-mail-v2.
 */
export const SECURITY_NOTICE_KINDS = [
  "sessions_revoked",
  "mfa_enrolled",
  "mfa_replaced",
  "recovery_code_used",
  "recovery_codes_regenerated",
  "mfa_recovery_requested",
  "mfa_replacement_authorized",
] as const;
export type SecurityNoticeKind = (typeof SECURITY_NOTICE_KINDS)[number];

export const TOKEN_MESSAGE_KINDS = ["verification", "password_reset", "invitation"] as const;
export const OUTBOX_MESSAGE_KINDS = ["password_changed", "security_notice"] as const;
export const MESSAGE_KINDS = [...TOKEN_MESSAGE_KINDS, ...OUTBOX_MESSAGE_KINDS] as const;
export type MessageKind = (typeof MESSAGE_KINDS)[number];
export type TokenMessageKind = (typeof TOKEN_MESSAGE_KINDS)[number];
export type OutboxMessageKind = (typeof OUTBOX_MESSAGE_KINDS)[number];

/**
 * Version of the rendered templates. A staged outbox job records the version it was rendered
 * with; if the running code renders another version, the job is abandoned (never re-sent with
 * different content under the same idempotency key). Bump on ANY change of rendered output.
 * teka-mail-v1: Phase 3B.3 / 3D.1 texts. teka-mail-v2 (Phase 4 A2): mfa_recovery_requested
 * reworded (Root M1/M2). A job still pending under teka-mail-v1 when v2 code runs is abandoned
 * (abandoned_changed / payload_changed), never re-rendered, re-bound or re-sent.
 */
export const MAIL_TEMPLATE_VERSION = "teka-mail-v2";

/**
 * Invitation validity in days. The authoritative expiry is SQL (migration 0006:
 * `now() + interval '7 days'`); tests/unit/mail-templates.test.ts proves the two agree.
 */
export const INVITATION_VALIDITY_DAYS = 7;

/** A logical message: what is to be said, never how or to which provider. */
export type MailMessage =
  | { kind: "verification"; to: string; url: string }
  | { kind: "password_reset"; to: string; url: string }
  | { kind: "invitation"; to: string; url: string }
  | { kind: "password_changed"; to: string }
  | { kind: "security_notice"; to: string; notice: SecurityNoticeKind };

export const NOTICES: Record<SecurityNoticeKind, { subject: string; paragraphs: string[] }> = {
  sessions_revoked: {
    subject: "Des sessions de votre compte ont été fermées",
    paragraphs: ["Une ou plusieurs sessions de votre compte Teka Edu viennent d’être fermées depuis la page « Mon compte ».", "Si vous n’êtes pas à l’origine de cette action, changez votre mot de passe."],
  },
  mfa_enrolled: {
    subject: "Vérification en deux étapes activée",
    paragraphs: ["La vérification en deux étapes est maintenant activée sur votre compte Teka Edu. Toutes vos sessions ont été fermées.", "Si vous n’êtes pas à l’origine de ce changement, contactez immédiatement le responsable du projet."],
  },
  mfa_replaced: {
    subject: "Application d’authentification remplacée",
    paragraphs: ["L’application d’authentification de votre compte Teka Edu a été remplacée et de nouveaux codes de récupération ont été créés. Toutes vos sessions ont été fermées.", "Si vous n’êtes pas à l’origine de ce changement, contactez immédiatement le responsable du projet."],
  },
  recovery_code_used: {
    subject: "Un code de récupération a été utilisé",
    paragraphs: ["Un code de récupération de votre compte Teka Edu vient d’être utilisé. Il n’est plus valable.", "Si vous n’êtes pas à l’origine de cette action, contactez immédiatement le responsable du projet."],
  },
  recovery_codes_regenerated: {
    subject: "Nouveaux codes de récupération",
    paragraphs: ["De nouveaux codes de récupération ont été créés pour votre compte Teka Edu. Les anciens codes ne sont plus valables.", "Si vous n’êtes pas à l’origine de ce changement, changez votre mot de passe et contactez le responsable du projet."],
  },
  mfa_recovery_requested: {
    subject: "Demande d’accès sans application d’authentification",
    paragraphs: ["Une connexion à votre compte Teka Edu a demandé un accès sans l’application d’authentification. Aucun accès n’a été accordé par cette demande. Une demande seule ne permet pas de remplacer votre second facteur.", "Si vous n’êtes pas à l’origine de cette demande, changez votre mot de passe."],
  },
  mfa_replacement_authorized: {
    subject: "Remplacement du second facteur autorisé",
    paragraphs: ["Le responsable du projet a autorisé le remplacement de l’application d’authentification de votre compte Teka Edu, pour une durée limitée. Toutes vos sessions ont été fermées.", "Si vous n’avez rien demandé, contactez immédiatement le responsable du projet."],
  },
};

export function isSecurityNoticeKind(v: unknown): v is SecurityNoticeKind {
  return typeof v === "string" && (SECURITY_NOTICE_KINDS as readonly string[]).includes(v);
}

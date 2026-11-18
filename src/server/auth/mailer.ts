/**
 * Transactional e-mail. Phase 3A-3C: delivered ONLY to the local test inbox (Mailpit). Phase
 * 3D.1 keeps this public `Mailer` interface (five methods) and every caller unchanged, and
 * composes it from the provider-neutral modules of src/server/mail/:
 *   render (pure French templates) -> freeze (payload + opaque idempotency key, once)
 *   -> deliver (transport + bounded attempts, real cancellation) -> best-effort ledger trace.
 * createMailer() is the local Mailpit composition (SMTP destination guarded by
 * assertLocalSmtp; no external relay). The Resend transport exists (transports/resend.ts) but
 * no runtime selects it in Phase 3D (config.ts: refused while TEKA_ENV is local/test/ci).
 *
 * A method resolves only when a provider ACCEPTED the message (never "delivered") and throws
 * `mail_delivery_failed` otherwise, as before (failed OR unconfirmed). Links and tokens are
 * never logged; failures log the kind, an outcome code and the attempt count only.
 * Token-free notices are no longer sent through these methods by the auth, account, MFA and
 * operator flows: they are staged in the outbox inside their transaction (mail/outbox.ts),
 * which reuses this mailer's frozen-attempt capability.
 */
import type { MailMessage, SecurityNoticeKind } from "../mail/catalog";
import { AWAITED_BUDGET_MS, BACKGROUND_BUDGET_MS, attemptOnce, deliver, freezeMail, logUnconfirmed, type Clock, type FrozenMail, type MailTransport } from "../mail/delivery";
import type { MailLedger } from "../mail/ledger";
import type { RenderContext } from "../mail/templates";
import { createMailpitTransport } from "../mail/transports/mailpit";
import type { ProductionMailConfig } from "../mail/config";
import { createResendClient } from "../mail/resend-client";
import { createResendTransport, type ResendLikeClient } from "../mail/transports/resend";

export { SECURITY_NOTICE_KINDS, type SecurityNoticeKind } from "../mail/catalog";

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
  /**
   * Phase 3B.3 account-security notifications, sent only AFTER the change committed. They
   * carry no link, code, key, token or device detail.
   */
  sendSecurityNotice(to: string, kind: SecurityNoticeKind): Promise<void>;
};

/** What the outbox needs from a real mailer: its render context, sender and one cancellable attempt. */
export type FrozenAttemptCapability = {
  readonly render: RenderContext;
  readonly from: string;
  readonly transport: Pick<MailTransport, "provider" | "idempotent">;
  attempt(mail: FrozenMail, timeoutMs: number): ReturnType<typeof attemptOnce>;
};

const FROZEN = Symbol.for("teka.mail.frozen-attempt");
type WithFrozen = Mailer & { [FROZEN]?: FrozenAttemptCapability };

/** The frozen-attempt capability of a mailer built here; undefined for a test double. */
export function frozenAttemptOf(mailer: Mailer): FrozenAttemptCapability | undefined {
  return (mailer as WithFrozen)[FROZEN];
}

export type MailRuntime = { transport: MailTransport; from: string; render: RenderContext; ledger?: MailLedger; clock?: Clock };

/** Any transport (Mailpit locally; a fake or, later, Resend in tests and deployments). */
export function createMailerFromRuntime(rt: MailRuntime): Mailer {
  const send = async (message: MailMessage, budgetMs: number) => {
    // Rendering refuses a link outside the application origin before anything is sent.
    const frozen = freezeMail(message, rt.render, rt.from);
    const report = await deliver(rt.transport, frozen, { budgetMs, clock: rt.clock });
    if (message.kind === "verification" || message.kind === "password_reset" || message.kind === "invitation") {
      rt.ledger?.trace(message.kind, report);
    }
    if (report.status !== "accepted") {
      logUnconfirmed(message.kind, report);
      throw new Error("mail_delivery_failed");
    }
  };
  const mailer: WithFrozen = {
    sendVerification: (to, url) => send({ kind: "verification", to, url }, BACKGROUND_BUDGET_MS),
    sendPasswordReset: (to, url) => send({ kind: "password_reset", to, url }, BACKGROUND_BUDGET_MS),
    sendPasswordChanged: (to) => send({ kind: "password_changed", to }, BACKGROUND_BUDGET_MS),
    // Awaited by the invitation route: 8 s in total (Root Q5), then "failed" (= unconfirmed).
    sendInvitation: (to, url) => send({ kind: "invitation", to, url }, AWAITED_BUDGET_MS),
    sendSecurityNotice: (to, kind) => send({ kind: "security_notice", to, notice: kind }, BACKGROUND_BUDGET_MS),
  };
  Object.defineProperty(mailer, FROZEN, {
    enumerable: false,
    value: Object.freeze({ render: rt.render, from: rt.from, transport: { provider: rt.transport.provider, idempotent: rt.transport.idempotent }, attempt: (mail: FrozenMail, timeoutMs: number) => attemptOnce(rt.transport, mail, timeoutMs) }),
  });
  return mailer;
}

type MailerConfig = { host: string; port: number; from: string; appOrigin: string; ledger?: MailLedger };

/** The local composition: Mailpit transport, local templates (with the local-inbox notice). */
export function createMailer(cfg: MailerConfig): Mailer {
  return createMailerFromRuntime({ transport: createMailpitTransport({ host: cfg.host, port: cfg.port }), from: cfg.from, render: { origin: cfg.appOrigin, mode: "local" }, ledger: cfg.ledger });
}

/**
 * OVH production readiness: the production composition (TEKA_ENV=production only). The reviewed Resend client is built
 * from the VALIDATED production mail configuration (resend-client.ts: fixed API origin, fixed user agent, debug off,
 * SDK environment overrides refused), production templates (no local notice; links must be HTTPS on the production
 * origin). `client` is injectable for tests (a fake ResendLikeClient); nothing here sends by itself.
 */
export function createProductionMailer(cfg: { mail: ProductionMailConfig; ledger?: MailLedger; client?: ResendLikeClient }): Mailer {
  const client = cfg.client ?? createResendClient(cfg.mail);
  return createMailerFromRuntime({ transport: createResendTransport(client), from: cfg.mail.from, render: { origin: cfg.mail.appOrigin, mode: "production" }, ledger: cfg.ledger });
}

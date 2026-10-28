/**
 * Phase 3D.1 Mailpit transport (local development and CI): SMTP to the local test inbox only
 * (assertLocalSmtp), no TLS, no auth, no logging. SMTP has NO idempotency: an attempt whose
 * outcome is uncertain is never retried (outcome.ts), so a message is not delivered twice.
 *
 * Cancellation is real: the transport opens the TCP socket itself (nodemailer getSocket) and
 * destroys it when the attempt's signal aborts, which ends nodemailer's send promptly.
 * Classification (conservative):
 * - socket never connected                      -> refused_retryable (nothing was sent);
 * - a server reply code 4xx / 5xx               -> refused_retryable / rejected (decided);
 * - 250 with the recipient accepted             -> accepted;
 * - anything else after the connection opened   -> uncertain (the DATA may have been taken).
 */
import net from "node:net";
import nodemailer from "nodemailer";
import { assertLocalSmtp } from "../../config/local-guards";
import type { MailTransport } from "../delivery";
import type { AttemptResult } from "../outcome";

type SmtpError = { responseCode?: unknown };

export function createMailpitTransport(cfg: { host: string; port: number }): MailTransport {
  assertLocalSmtp(cfg.host, cfg.port);
  return {
    provider: "mailpit",
    idempotent: false,
    send(mail, { signal }) {
      return new Promise<AttemptResult>((resolve) => {
        let socket: net.Socket | null = null;
        let connected = false;
        let done = false;
        const finish = (r: AttemptResult) => {
          if (done) return;
          done = true;
          signal.removeEventListener("abort", onAbort);
          socket?.destroy();
          resolve(r);
        };
        const onAbort = () => {
          // An error (not a plain destroy) so nodemailer's callbacks always settle.
          socket?.destroy(new Error("attempt deadline"));
          if (!connected) finish({ class: "refused_retryable", code: "connect_failed" });
        };
        if (signal.aborted) {
          finish({ class: "refused_retryable", code: "connect_failed" });
          return;
        }
        signal.addEventListener("abort", onAbort, { once: true });
        const transport = nodemailer.createTransport({
          host: cfg.host,
          port: cfg.port,
          secure: false,
          ignoreTLS: true,
          logger: false,
          debug: false,
          // The attempt deadline is enforced by the signal; these only bound idle phases.
          greetingTimeout: 10_000,
          socketTimeout: 10_000,
          getSocket: (_options: unknown, callback: (err: Error | null, socketOptions?: { connection: net.Socket }) => void) => {
            // Deadline already passed (nodemailer prepares the message asynchronously): no socket at all.
            if (done || signal.aborted) {
              callback(new Error("attempt deadline"));
              return;
            }
            const s = net.connect({ host: cfg.host, port: cfg.port });
            socket = s;
            const onError = (e: Error) => callback(e);
            s.once("error", onError);
            s.once("connect", () => {
              connected = true;
              s.removeListener("error", onError);
              callback(null, { connection: s });
            });
          },
        });
        transport.sendMail(
          { from: mail.from, to: mail.to, subject: mail.subject, text: mail.text, html: mail.html, disableFileAccess: true, disableUrlAccess: true },
          (err: (Error & SmtpError) | null, info: { accepted?: unknown[]; rejected?: unknown[] } | undefined) => {
            if (!err) {
              const accepted = Array.isArray(info?.accepted) && info.accepted.length === 1 && (!Array.isArray(info.rejected) || info.rejected.length === 0);
              finish(accepted ? { class: "accepted", code: "accepted" } : { class: "rejected", code: "smtp_rejected" });
              return;
            }
            if (!connected) {
              finish({ class: "refused_retryable", code: "connect_failed" });
              return;
            }
            const rc = typeof err.responseCode === "number" && Number.isInteger(err.responseCode) ? err.responseCode : undefined;
            if (rc !== undefined && rc >= 400 && rc < 500) finish({ class: "refused_retryable", code: "smtp_refused" });
            else if (rc !== undefined && rc >= 500 && rc < 600) finish({ class: "rejected", code: "smtp_rejected" });
            else finish({ class: "uncertain", code: signal.aborted ? "timeout" : "network" });
          },
        );
      });
    },
  };
}

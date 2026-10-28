/**
 * Phase 3D.1: the ONLY place the official Resend SDK (resend@6.35.0, exact pin) is constructed.
 * Not imported by any runtime module in Phase 3D (no production runtime exists; getEnv() is
 * local/test/ci only): it is exercised by unit tests over a fake fetch and is the reviewed entry
 * point for a later, separately authorised production deployment.
 *
 * SDK footguns closed here (Root's primary review of the 6.35.0 source):
 * - a missing key makes the SDK fall back to process.env.RESEND_API_KEY: the key always comes
 *   from a VALIDATED production configuration (validateProductionMailConfig), never implicitly;
 * - RESEND_BASE_URL / RESEND_USER_AGENT would redirect the key and the tokens: the approved API
 *   origin and a fixed user agent are passed explicitly, and the environment overrides are
 *   refused again at construction time;
 * - RESEND_DEBUG=true makes the SDK console.error raw provider errors: refused, and the built
 *   client must report debug off;
 * - only `emails.send` is exposed to the transport (no domain, key or webhook management).
 */
import { Resend } from "resend";
import { isValidatedProductionMailConfig, MailConfigError, productionApiKeyOf, RESEND_API_ORIGIN, RESEND_SDK_ENV_OVERRIDES, type MailEnv, type ProductionMailConfig } from "./config";
import type { ResendLikeClient, ResendSendOptions, ResendSendPayload } from "./transports/resend";

export const TEKA_USER_AGENT = "teka-edu-mail/1";

export function createResendClient(config: ProductionMailConfig, env: MailEnv = process.env): ResendLikeClient {
  if (!isValidatedProductionMailConfig(config)) throw new MailConfigError(["the Resend client needs a validated production configuration"]);
  const key = productionApiKeyOf(config);
  if (!key) throw new MailConfigError(["the Resend client needs a validated production configuration"]);
  const overrides = RESEND_SDK_ENV_OVERRIDES.filter((n) => env[n] !== undefined || process.env[n] !== undefined);
  if (overrides.length) throw new MailConfigError(overrides.map((n) => `${n} must not be set`));
  if (config.apiOrigin !== RESEND_API_ORIGIN) throw new MailConfigError(["the Resend API origin is fixed"]);
  const client = new Resend(key, { baseUrl: RESEND_API_ORIGIN, userAgent: TEKA_USER_AGENT });
  if (client.baseUrl !== RESEND_API_ORIGIN || client.userAgent !== TEKA_USER_AGENT || Reflect.get(client, "debug") !== false) {
    throw new MailConfigError(["the Resend client did not take the approved origin, user agent and debug setting"]);
  }
  return {
    emails: {
      send: (payload: ResendSendPayload, options: ResendSendOptions) =>
        client.emails.send({ from: payload.from, to: [...payload.to], subject: payload.subject, html: payload.html, text: payload.text }, { idempotencyKey: options.idempotencyKey, signal: options.signal }),
    },
  };
}

/**
 * TEKA-V2-P07B1: the site-wide visual identity, an EXPLICIT deployment setting (owner order §6).
 *
 * TEKA_V2_SITE_IDENTITY=oka  → every page (public, sign-in, family, account, editorial, administration) uses the approved
 *                              Phase 01 « Le jardin d'Oka » identity (<html data-theme="oka">, src/app/styles/oka-theme.css).
 * absent / anything else     → off (default). The Oka identity then applies only where V2 is already decided:
 *                              V2 family pages (.app[data-family="v2"], per household) and child screens (.teka-phase01).
 *                              V1 households, public visitors and staff keep the V1 « Atelier clair ».
 *
 * Before 07-B.1 the whole-site theme was implied by the local fixture build (canUseV2Foundations()); that coupling is
 * removed: the fixture build and a release deployment now behave the same unless this setting is given. Production
 * does not set it; turning it on in production replaces the V1 look for every visitor and needs a separate owner
 * authorization (docs/v2-phase07b1/identity/README.md). Purely presentational: no data, permission or route depends
 * on it. Pure, never throws, exact value only (no trimming, no case folding).
 */
export const SITE_IDENTITY_OKA = "oka";

export type SiteIdentity = "oka" | "per_household";

type EnvLike = Readonly<Record<string, string | undefined>>;

export function siteIdentity(env: EnvLike = process.env): SiteIdentity {
  try {
    return env !== null && typeof env === "object" && env.TEKA_V2_SITE_IDENTITY === SITE_IDENTITY_OKA ? "oka" : "per_household";
  } catch {
    return "per_household";
  }
}

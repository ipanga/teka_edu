/** Dates of the account page, in the same zones as the server pages (src/server/pages/family.ts). */
const DATETIME_FR = new Intl.DateTimeFormat("fr-FR", { dateStyle: "long", timeStyle: "short", timeZone: "Africa/Kinshasa" });
const TIME_FR = new Intl.DateTimeFormat("fr-FR", { timeStyle: "short", timeZone: "Africa/Kinshasa" });
const DAY_FR = new Intl.DateTimeFormat("fr-FR", { dateStyle: "long", timeZone: "UTC" });

export function dateTimeFr(iso: string): string {
  return DATETIME_FR.format(new Date(iso));
}
export function timeFr(iso: string): string {
  return TIME_FR.format(new Date(iso));
}
/** A calendar day "YYYY-MM-DD" (no time zone shift). */
export function dayFr(day: string): string {
  return DAY_FR.format(new Date(`${day}T00:00:00Z`));
}

export const ROLE_LABEL = {
  superadmin: "Superadmin (administration de la plateforme)",
  pedagogical_admin: "Administration pédagogique",
  editorial_owner: "Responsable éditorial",
} as const;

/** Six digits, spaces ignored (what the server accepts for a code of the application). */
export function cleanTotp(value: string): string {
  return value.normalize("NFKC").replace(/\s+/g, "");
}
export const TOTP_FORMAT = /^[0-9]{6}$/;

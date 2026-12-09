import { CLASS_LABEL_FR } from "@/shared/class-labels";

/** TEKA-V2-P07C console formatting (French, fixed time zone of the product). */
const DATE = new Intl.DateTimeFormat("fr-FR", { dateStyle: "medium", timeZone: "UTC" });
const DATETIME = new Intl.DateTimeFormat("fr-FR", { dateStyle: "medium", timeStyle: "short", timeZone: "Africa/Kinshasa" });
const MONTH = new Intl.DateTimeFormat("fr-FR", { month: "long", year: "numeric", timeZone: "UTC" });

export const fmtDate = (iso: string) => DATE.format(new Date(`${iso.slice(0, 10)}T00:00:00Z`));
export const fmtDateTime = (iso: string) => DATETIME.format(new Date(iso));
export const fmtMonth = (ym: string) => MONTH.format(new Date(`${ym}-01T00:00:00Z`));
export const shortRef = (uuid: string) => uuid.slice(0, 8);
export const GRADE_FR: Readonly<Record<string, string>> = CLASS_LABEL_FR;

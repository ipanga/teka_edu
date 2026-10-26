import { redirect } from "next/navigation";
import type { Actor } from "../actor/actor";
import { getDb } from "../db/client";
import { listMyHouseholds } from "../services/households";
import type { HouseholdView } from "@/shared/contracts/households";
import { requireFamilyActor } from "./actor";

/** Family pages: the actor and the household being displayed (an owned one first). */
export async function loadFamilyContext(): Promise<{ actor: Actor; household: HouseholdView }> {
  const actor = await requireFamilyActor();
  const households = await listMyHouseholds(getDb(), actor);
  const household = households.find((h) => h.myRole === "owner") ?? households[0];
  if (!household) redirect("/bienvenue");
  return { actor, household };
}

const DATE_FR = new Intl.DateTimeFormat("fr-FR", { dateStyle: "long", timeZone: "Africa/Kinshasa" });
const DATETIME_FR = new Intl.DateTimeFormat("fr-FR", { dateStyle: "long", timeStyle: "short", timeZone: "Africa/Kinshasa" });

export function formatDateFr(iso: string | Date): string {
  return DATE_FR.format(typeof iso === "string" ? new Date(iso) : iso);
}
export function formatDateTimeFr(d: Date): string {
  return DATETIME_FR.format(d);
}

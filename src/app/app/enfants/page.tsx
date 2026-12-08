import { redirect } from "next/navigation";
import { ChildrenOverview, childrenMetadata } from "@/components/children/ChildrenOverview";
import { familyMode } from "@/server/pages/family-mode";

export const metadata = childrenMetadata;

/**
 * « Mes enfants ». V1 family: the list lives at /app (unchanged: this path redirects there). V2 family (TEKA-V2-P07B):
 * /app is « Qui joue aujourd'hui ? », so the list is served here.
 */
export default async function ChildrenIndex({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const sp = await searchParams;
  const page = await ChildrenOverview({ searchParams: sp, entry: "enfants" });
  if (familyMode() !== "v2") {
    const foyer = typeof sp.foyer === "string" ? `?foyer=${encodeURIComponent(sp.foyer)}` : "";
    redirect(`/app${foyer}`);
  }
  return page;
}

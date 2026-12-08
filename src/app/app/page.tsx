import { ChildrenOverview, childrenMetadata } from "@/components/children/ChildrenOverview";

export const metadata = childrenMetadata;

/** /app: « Mes enfants » for a V1 family; « Qui joue aujourd'hui ? » for a V2 family (TEKA-V2-P07B). */
export default async function ChildrenPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  return <ChildrenOverview searchParams={await searchParams} entry="app" />;
}

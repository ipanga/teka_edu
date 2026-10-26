import { redirect } from "next/navigation";

/** The children list lives at /app (« Mes enfants »). */
export default function ChildrenIndex(): never {
  redirect("/app");
}

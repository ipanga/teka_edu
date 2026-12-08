import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { StaffAreaPage } from "@/components/shell/StaffAreaDenied";
import { withAdminPage } from "@/server/pages/admin";

export const metadata: Metadata = { title: "Administration" };
export const dynamic = "force-dynamic";

/** Unknown /admin paths: the closed staff state for everyone but a validated Superadmin, who gets 404. */
export default async function AdminUnknown() {
  const page = await withAdminPage(() => Promise.resolve(null));
  if (page.kind === "closed") return <StaffAreaPage area="admin" />;
  notFound();
}

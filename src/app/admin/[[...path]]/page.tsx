import type { Metadata } from "next";
import { StaffAreaPage } from "@/components/shell/StaffAreaDenied";

export const metadata: Metadata = { title: "Administration" };

export default function AdminPage() {
  return <StaffAreaPage area="admin" />;
}

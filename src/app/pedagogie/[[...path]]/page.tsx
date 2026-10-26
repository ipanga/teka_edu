import type { Metadata } from "next";
import { StaffAreaPage } from "@/components/shell/StaffAreaDenied";

export const metadata: Metadata = { title: "Administration pédagogique" };

export default function PedagogyAdminPage() {
  return <StaffAreaPage area="pedagogie" />;
}

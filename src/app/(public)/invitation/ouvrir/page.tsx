import type { Metadata } from "next";
import { InvitationOpener } from "@/components/invitations/InvitationOpener";

export const metadata: Metadata = { title: "Invitation", referrer: "no-referrer" };

/** The e-mailed link's landing: generic, reads its fragment once client-side (see InvitationOpener). */
export default function InvitationOpenPage() {
  return <InvitationOpener />;
}

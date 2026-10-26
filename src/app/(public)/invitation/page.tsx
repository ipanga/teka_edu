import type { Metadata } from "next";
import { InvitationLanding } from "@/components/invitations/InvitationLanding";

export const metadata: Metadata = { title: "Invitation", referrer: "no-referrer" };

/**
 * Generic invitation page. It carries no token and no state in its URL: the browser sends
 * the private handoff cookie only to /api/v1/invitations/*, and the server decides what
 * to show (see InvitationLanding).
 */
export default function InvitationPage() {
  return <InvitationLanding />;
}

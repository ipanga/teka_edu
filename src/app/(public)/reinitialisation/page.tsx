import type { Metadata } from "next";
import { ResetPasswordForm } from "@/components/forms/ResetPasswordForm";

export const metadata: Metadata = { title: "Nouveau mot de passe" };

// The token is read and stripped by the client component; the server never renders it.
export default function ResetPasswordPage() {
  return <ResetPasswordForm />;
}

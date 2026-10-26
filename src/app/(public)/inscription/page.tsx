import type { Metadata } from "next";
import { RegisterForm } from "@/components/forms/RegisterForm";

export const metadata: Metadata = { title: "Créer un compte parent" };

export default function RegisterPage() {
  return <RegisterForm />;
}

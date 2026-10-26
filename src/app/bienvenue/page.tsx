import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { OnboardingForm } from "@/components/forms/OnboardingForm";
import { AppShell } from "@/components/shell/AppShell";
import { requireFamilyActor } from "@/server/pages/actor";

export const metadata: Metadata = { title: "Bienvenue" };

export default async function WelcomePage() {
  const actor = await requireFamilyActor();
  if (actor.memberships.some((m) => m.role === "owner")) redirect("/app");
  return (
    <AppShell current={null} email={actor.email}>
      <div className="page-head">
        <p className="eyebrow">Bienvenue</p>
        <h1>Créer votre foyer</h1>
      </div>
      <div className="onboarding-body">
        <OnboardingForm />
      </div>
    </AppShell>
  );
}

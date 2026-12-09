import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { OnboardingForm } from "@/components/forms/OnboardingForm";
import { AppShell } from "@/components/shell/AppShell";
import { loadOnboardingShell } from "@/server/pages/family";
import { familyMode } from "@/server/pages/family-mode";

export const metadata: Metadata = { title: "Bienvenue" };

export default async function WelcomePage() {
  // TEKA-V2-P07D (TD-7): the shell's family mode is decided by the loader (V2 navigation for a V2 adult).
  const { actor, owner } = await loadOnboardingShell();
  if (owner) redirect("/app");
  return (
    <AppShell current={null} email={actor.email}>
      <div className="page-head">
        <p className="eyebrow">Bienvenue</p>
        <h1>Créer votre foyer</h1>
      </div>
      <div className="onboarding-body">
        <OnboardingForm childrenHref={familyMode() === "v2" ? "/app/enfants" : "/app"} />
      </div>
    </AppShell>
  );
}

import Link from "next/link";
import type { ReactNode } from "react";
import { Brand } from "@/components/ui/Brand";
import { getPublicSignInStatus } from "@/server/pages/actor";
import { LocalStrip } from "./LocalStrip";

/**
 * Public pages (landing, authentication, draft notices): Direction A public shell. The header's signed-in status uses
 * the "public_status" mode (admin remediation): a public view is never staff activity and never ends a session on the
 * idle clock (see getPublicSignInStatus). The « Mon espace » continuation is never prefetched: a prefetch of /app is
 * a protected request (it would run the authorising check-and-touch without any user action).
 */
export async function PublicShell({ children }: { children: ReactNode }) {
  const { signedIn } = await getPublicSignInStatus();
  return (
    <>
      <LocalStrip />
      <div className="pub">
        <header className="pub-head">
          <Brand href="/" />
          <nav aria-label="Compte">
            {signedIn ? (
              <Link className="btn btn-secondary" href="/app" prefetch={false}>
                Mon espace
              </Link>
            ) : (
              <>
                <Link className="btn btn-quiet" href="/connexion">
                  Se connecter
                </Link>
                <Link className="btn btn-primary" href="/inscription">
                  Créer un compte
                </Link>
              </>
            )}
          </nav>
        </header>
        <main id="main" className="view" tabIndex={-1}>
          {children}
        </main>
        <footer className="pub-foot">
          <span>Teka Edu · version locale de développement, octobre 2026</span>
          <nav aria-label="Pied de page">
            <Link href="/confidentialite">Confidentialité (projet)</Link>
            <Link href="/conditions">Conditions d’utilisation (projet)</Link>
          </nav>
        </footer>
      </div>
    </>
  );
}

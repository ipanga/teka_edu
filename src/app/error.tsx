"use client";

import Link from "next/link";

/** Generic error boundary: no technical detail, reassures that nothing was lost. */
export default function ErrorPage({ reset }: { error: Error; reset: () => void }) {
  return (
    <main id="main" className="view" tabIndex={-1}>
      <div className="auth-wrap">
        <div className="card state-card bad" role="alert">
          <h1>Un problème est survenu</h1>
          <p>La page n’a pas pu s’afficher. Réessayez dans un instant ; vos informations enregistrées ne sont pas perdues.</p>
          <div className="row">
            <button type="button" className="btn btn-primary" onClick={() => reset()}>
              Réessayer
            </button>
            <Link className="btn btn-quiet" href="/">
              Accueil
            </Link>
          </div>
        </div>
      </div>
    </main>
  );
}

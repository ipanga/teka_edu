import Link from "next/link";
import { Icon } from "@/components/ui/Icon";
import { LegalContent, type LegalDoc } from "./LegalContent";

export function LegalPage({ doc }: { doc: LegalDoc }) {
  return (
    <div className="auth-wrap legal-page">
      <div className="card stack legal">
        <p className="eyebrow">
          <Icon name="shield" />
          Document de travail
        </p>
        <h1>{doc === "conditions" ? "Conditions d’utilisation" : "Confidentialité"}</h1>
        <LegalContent doc={doc} />
        <div className="row">
          <Link className="btn btn-secondary" href="/inscription">
            Retour à l’inscription
          </Link>
          <Link className="btn btn-quiet" href="/">
            Accueil
          </Link>
        </div>
      </div>
    </div>
  );
}

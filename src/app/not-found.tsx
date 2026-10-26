import Link from "next/link";
import { Brand } from "@/components/ui/Brand";
import { LocalStrip } from "@/components/shell/LocalStrip";
import { StateCard } from "@/components/ui/StateCard";

export default function NotFound() {
  return (
    <>
      <LocalStrip />
      <div className="pub">
        <header className="pub-head">
          <Brand href="/" />
        </header>
        <main id="main" className="view" tabIndex={-1}>
          <StateCard
            kind="warn"
            icon="info"
            title="Page introuvable"
            actions={
              <Link className="btn btn-primary" href="/">
                Accueil
              </Link>
            }
          >
            <p>Cette page n’existe pas ou ne vous est pas accessible.</p>
          </StateCard>
        </main>
      </div>
    </>
  );
}

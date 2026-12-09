import Link from "next/link";
import { Icon, type IconName } from "@/components/ui/Icon";
import { canUseV2Foundations } from "@/server/v2/feature";
import { classListFr } from "@/shared/class-labels";

function Point({ icon, title, text }: { icon: IconName; title: string; text: string }) {
  return (
    <div className="pub-point card">
      <span className="ic">
        <Icon name={icon} />
      </span>
      <h3>{title}</h3>
      <p className="muted">{text}</p>
    </div>
  );
}

export default function LandingPage() {
  // TEKA-V2-P07B: where V2 is enabled, the offer is the V2 one (three classes, short daily games with Oka).
  // TEKA-V2-P07B review MAJOR-1: the V2 wording only in the local fixture build, never in a release deployment
  // (the public page has no household: invited pilot families are few, everyone else keeps the V1 wording).
  const v2 = canUseV2Foundations();
  return (
    <>
      <section className="pub-hero">
        <div className="stack-lg">
          <p className="eyebrow">
            <Icon name="sprout" />
            {v2 ? `${classListFr(["PS", "MS", "GS"], "et")} · 2026-2027` : `${classListFr(["PS", "GS"], "et")} · 2026-2027`}
          </p>
          <h1>Accompagner son enfant en français, un soir à la fois.</h1>
          <p className="lede">
            {v2
              ? "Chaque jour d’école, un petit jeu en français avec Oka, à faire avec un adulte. Un espace privé pour votre famille, et un suivi séparé pour chaque enfant."
              : "Des séances courtes, guidées par le parent et surtout hors écran. Un espace privé pour votre famille, et un suivi séparé pour chaque enfant."}
          </p>
          <div className="pub-cta">
            <Link className="btn btn-primary btn-lg" href="/inscription">
              Créer un compte parent
            </Link>
            <Link className="btn btn-secondary btn-lg" href="/connexion">
              J’ai déjà un compte
            </Link>
          </div>
          <p className="small muted">Teka Edu complète l’école ; il ne la remplace pas. Ce n’est pas un service officiel.</p>
        </div>
        <figure>
          <img
            src="/media/family-play-800.webp"
            srcSet="/media/family-play-480.webp 480w, /media/family-play-800.webp 800w, /media/family-play-1200.webp 1200w"
            sizes="(min-width: 760px) 50vw, 100vw"
            width={1200}
            height={800}
            alt="Un adulte et deux jeunes enfants jouent par terre avec des blocs en bois et un livre d’images ouvert, sans écran."
            decoding="async"
          />
        </figure>
      </section>
      <section className="stack-lg landing-section" aria-labelledby="how">
        <h2 id="how">Comment ça marche</h2>
        <div className="pub-points">
          <Point
            icon="home"
            title="Un espace privé par famille"
            text="Les profils, séances et observations de vos enfants ne seront visibles que par les adultes de votre foyer que vous autorisez."
          />
          <Point icon="users" title="Un suivi par enfant" text="Deux enfants de la même classe auront chacun leur propre historique. Pas de classement, pas de comparaison." />
          <Point
            icon="hand"
            title="Le parent guide, l’écran se pose"
            text={
              v2
                ? "Quelques activités courtes par jour d’école, avec un adulte à côté. L’enfant peut s’arrêter quand il veut\u202f: le jeu reprend où il s’est arrêté."
                : "Environ 45 minutes souples par enfant\u202f; pour la petite section, 10 à 15 minutes guidées seulement."
            }
          />
          <Point
            icon="book"
            title="Un programme suivi"
            text="Les objectifs suivent le programme français de l’école maternelle 2026-2027 et l’EVAR. Les leçons seront publiées mois par mois."
          />
        </div>
      </section>
      <section className="card card-sage stack landing-privacy" aria-labelledby="priv">
        <h2 id="priv">Ce que nous demandons, et ce que nous ne demandons pas</h2>
        <div className="grid-2">
          <ul className="list-dots">
            <li>Votre adresse e-mail et un mot de passe.</li>
            <li>Plus tard, un prénom d’usage (ou un surnom) pour chaque enfant, son niveau et sa date de début.</li>
          </ul>
          <ul className="list-dots">
            <li>Aucun nom de famille, date de naissance, photo, école ou adresse d’enfant.</li>
            <li>Aucun compte pour les enfants, aucune publicité, aucun traceur.</li>
          </ul>
        </div>
      </section>
    </>
  );
}

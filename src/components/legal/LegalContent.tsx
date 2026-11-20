export type LegalDoc = "confidentialite" | "conditions";

/** Public contact of the operator (owner decision 2026-11-20). */
export const LEGAL_CONTACT = "tekaedu@tootiye.com";
/** Version shown on both notices; change it with every material change of their content. */
export const LEGAL_VERSION = "20 novembre 2026"; // displayed; machine id: LEGAL_NOTICE_VERSION in src/shared/legal.ts

/**
 * Production privacy notice and terms (owner decision 2026-11-20: public, free, operated personally by its founder; no
 * company is named because none is incorporated). Every statement describes the deployed system as built: hosting
 * (OVHcloud: servers in Canada, encrypted backups in France), Cloudflare, Resend, Option B backups (15-minute sets kept
 * 3 days, daily sets up to 36 days),
 * requests by e-mail answered within 60 days (Code du numérique, art. 210). It claims no exemption and no completed
 * formality. Headings start at h2 inside a page or dialog.
 */
export function LegalContent({ doc, headingLevel = 2 }: { doc: LegalDoc; headingLevel?: 2 | 3 }) {
  const H = headingLevel === 2 ? "h2" : "h3";
  const contact = <a href={`mailto:${LEGAL_CONTACT}`}>{LEGAL_CONTACT}</a>;
  if (doc === "conditions") {
    return (
      <div className="stack legal">
        <p>Version du {LEGAL_VERSION}.</p>
        <H>Le service</H>
        <ul className="list-dots">
          <li>Teka Edu est un complément éducatif gratuit, en français, pour les enfants de petite et de grande section, guidé par un adulte à la maison. Il est exploité à titre personnel par son fondateur, une personne physique, et non par une société, sans activité commerciale ni publicité.</li>
          <li>Ce n’est ni une école ni un service officiel, et il ne garantit aucun résultat scolaire.</li>
          <li>Les leçons sont publiées mois par mois après validation éditoriale. Le service peut évoluer, être interrompu ou s’arrêter.</li>
        </ul>
        <H>Votre compte</H>
        <ul className="list-dots">
          <li>L’inscription est ouverte à tout adulte. Le compte est personnel ; les enfants n’ont pas de compte.</li>
          <li>Vous n’ajoutez un enfant que si vous êtes son parent ou si vous êtes autorisé par la personne qui exerce l’autorité parentale.</li>
          <li>Vous gardez votre mot de passe secret. Un usage abusif ou une atteinte à la sécurité ou à la vie privée d’autrui peut entraîner la suspension du compte.</li>
        </ul>
        <H>Contact</H>
        <p>Pour toute question : {contact}.</p>
      </div>
    );
  }
  return (
    <div className="stack legal">
      <p>Version du {LEGAL_VERSION}.</p>
      <H>Qui traite vos données</H>
      <p>
        Teka Edu est un service éducatif gratuit, sans publicité ni exploitation commerciale, exploité à titre personnel par son fondateur, une personne physique, et non par une société. Contact pour
        toute question ou demande : {contact}.
      </p>
      <H>Pourquoi</H>
      <ul className="list-dots">
        <li>Fournir les leçons, suivre les séances et les observations de chaque enfant, et sécuriser les comptes.</li>
        <li>Vos données ne sont ni vendues, ni louées, ni utilisées pour de la publicité.</li>
      </ul>
      <H>Ce que nous traitons</H>
      <ul className="list-dots">
        <li>Votre compte : adresse e-mail, empreinte du mot de passe (jamais le mot de passe en clair), sessions, second facteur pour l’équipe éditoriale, et des journaux de sécurité minimaux (connexions, limites de tentatives).</li>
        <li>Votre foyer : son nom facultatif, ses adultes et les accès accordés à chacun.</li>
        <li>Pour chaque enfant que vous ajoutez : un prénom d’usage ou un surnom, le niveau, l’année scolaire, la date de début, les séances et les observations que vous notez.</li>
      </ul>
      <H>Ce que nous ne demandons pas</H>
      <ul className="list-dots">
        <li>Ni nom de famille, date de naissance, photo, école, adresse ou téléphone d’enfant ; aucun compte enfant.</li>
        <li>Aucune publicité, aucun traceur tiers, aucune analyse comportementale.</li>
      </ul>
      <H>Qui y a accès</H>
      <ul className="list-dots">
        <li>Les adultes de votre foyer, selon les accès décidés par le propriétaire du foyer. Chaque foyer est isolé des autres.</li>
        <li>L’équipe éditoriale et d’administration ne voit ni les prénoms ni les observations des enfants.</li>
        <li>Le fondateur, comme administrateur technique, peut accéder aux serveurs et à la base de données pour la maintenance et la sécurité, et à aucune autre fin.</li>
      </ul>
      <H>Hébergement et prestataires, hors de la RDC</H>
      <ul className="list-dots">
        <li>Les serveurs et la base de données sont hébergés par OVHcloud au Canada ; les sauvegardes chiffrées sont conservées par OVHcloud en France.</li>
        <li>Cloudflare protège et achemine le trafic du site ; Resend envoie les e-mails du service (vérification, réinitialisation, avis de sécurité) et reçoit pour cela votre adresse e-mail.</li>
        <li>Vos données sont donc hébergées et transmises hors de la République démocratique du Congo, dans des pays qui peuvent ne pas offrir un niveau de protection équivalent. L’inscription vous demande d’y consentir expressément ; ce consentement, avec la version de cette politique, est enregistré avec votre compte.</li>
      </ul>
      <H>Conservation et sauvegardes</H>
      <ul className="list-dots">
        <li>Vos données sont conservées tant que votre compte existe.</li>
        <li>La base est sauvegardée, chiffrée, chez OVHcloud en France : toutes les 15 minutes (copies gardées 3 jours) et chaque jour (copies gardées au plus 36 jours). Après une suppression, les données disparaissent des sauvegardes à leur expiration.</li>
        <li>Après une restauration exceptionnelle depuis une sauvegarde, il peut vous être demandé de redéfinir votre mot de passe, et les changements des dernières minutes peuvent être perdus.</li>
      </ul>
      <H>Vos droits</H>
      <ul className="list-dots">
        <li>Vous pouvez demander l’accès à vos données, leur rectification ou leur suppression, vous opposer à leur traitement et retirer votre consentement, en écrivant à {contact} depuis l’adresse de votre compte. Une réponse est donnée au plus tard dans les 60 jours.</li>
        <li>Dans l’application, vous pouvez déjà modifier et archiver le profil d’un enfant. L’export et la suppression du compte en libre-service ne sont pas encore disponibles : ils se font sur demande.</li>
      </ul>
    </div>
  );
}

export const LEGAL_TITLES: Record<LegalDoc, string> = {
  confidentialite: "Politique de confidentialité",
  conditions: "Conditions d’utilisation",
};

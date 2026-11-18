import { Notice } from "@/components/ui/Notice";

export type LegalDoc = "confidentialite" | "conditions";

/**
 * Draft notices, adapted from the approved Phase 2B prototype wording.
 * NOT legally validated: they must be written and reviewed (data protection, children's
 * data, hosting) before any production use. Headings start at h2 inside a page or dialog.
 */
export function LegalContent({ doc, headingLevel = 2 }: { doc: LegalDoc; headingLevel?: 2 | 3 }) {
  const H = headingLevel === 2 ? "h2" : "h3";
  const draft = (
    <Notice tone="ochre" role="note">
      <p>
        <strong>Projet de texte, non validé juridiquement.</strong> Il résume les choix de conception retenus. Le texte final doit être
        rédigé et relu (protection des données, données d’enfants, hébergement) avant toute mise en service publique.
        {process.env.TEKA_ENV === "production"
          ? null
          : " Cette version locale sert à la préparation éditoriale et aux essais familiaux ; les données d’enfants doivent rester fictives."}
      </p>
    </Notice>
  );
  if (doc === "conditions") {
    return (
      <div className="stack legal">
        {draft}
        <ul className="list-dots">
          <li>Teka Edu est un complément familial à l’école ; ce n’est ni une école ni un service officiel, et il ne garantit aucun résultat scolaire.</li>
          <li>Le compte est personnel à un adulte. Les enfants n’ont pas de compte.</li>
          <li>Le propriétaire du foyer décidera qui y est invité et quels profils chaque adulte peut voir (fonction à venir).</li>
          <li>Les leçons seront publiées mois par mois après validation éditoriale.</li>
          <li>L’export des données et la suppression du compte en libre-service sont prévus ; ils ne sont pas encore disponibles dans cette version.</li>
        </ul>
      </div>
    );
  }
  return (
    <div className="stack legal">
      {draft}
      <H>Ce que nous traitons</H>
      <ul className="list-dots">
        <li>Votre compte : adresse e-mail, mot de passe (jamais stocké en clair : seule une empreinte calculée par la bibliothèque d’authentification), sessions.</li>
        <li>Votre foyer : son nom facultatif et ses adultes.</li>
        <li>Plus tard, pour chaque enfant : un prénom d’usage ou un surnom, le niveau, l’année scolaire, la date de début choisie, les séances et les observations que vous notez.</li>
      </ul>
      <H>Ce que nous ne demandons pas</H>
      <ul className="list-dots">
        <li>Ni nom de famille, date de naissance, photo, école ou adresse d’enfant ; aucun compte enfant.</li>
        <li>Aucune publicité, aucun traceur tiers, aucune analyse comportementale.</li>
      </ul>
      <H>Qui y a accès</H>
      <ul className="list-dots">
        <li>Les adultes de votre foyer, selon les accès décidés par le propriétaire.</li>
        <li>L’équipe d’administration verra des informations de compte (adresse, dates, statut, nombres) et des statistiques agrégées, jamais les prénoms ni les observations des enfants.</li>
      </ul>
      <H>Vos droits (proposition)</H>
      <ul className="list-dots">
        <li>Exporter vos données, les corriger, supprimer un profil d’enfant ou votre compte, en libre-service (fonctions à venir).</li>
        <li>Durées de conservation proposées : suppression effective après 7 jours d’annulation possible ; sauvegardes chiffrées expirées sous 35 jours.</li>
      </ul>
      <H>À confirmer avant toute mise en service</H>
      <ul className="list-dots">
        <li>Identité du responsable du traitement et contact.</li>
        <li>Base légale, règles applicables (dont le Code du numérique de la RDC) et formalités éventuelles auprès de l’autorité compétente.</li>
        <li>Lieu d’hébergement et conditions d’un éventuel transfert de données hors de la RDC.</li>
      </ul>
    </div>
  );
}

export const LEGAL_TITLES: Record<LegalDoc, string> = {
  confidentialite: "Politique de confidentialité (projet)",
  conditions: "Conditions d’utilisation (projet)",
};

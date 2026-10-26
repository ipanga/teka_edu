/** French interface copy chosen from stable API problem codes. */
import type { ProblemCode } from "../contracts/problem";

export const PASSWORD_MESSAGES = {
  password_too_short: "Choisissez un mot de passe d’au moins 15 caractères.",
  password_too_long: "Le mot de passe ne doit pas dépasser 128 caractères.",
  password_blank: "Le mot de passe ne peut pas contenir uniquement des espaces.",
  password_blocklisted: "Ce mot de passe est trop courant ou contient votre adresse : choisissez-en un autre.",
} as const;

const MESSAGES: Partial<Record<ProblemCode, string>> = {
  ...PASSWORD_MESSAGES,
  invalid_credentials: "Adresse ou mot de passe incorrect. Vérifiez la saisie ou réinitialisez votre mot de passe.",
  email_unverified: "Confirmez d’abord votre adresse e-mail. Nous pouvons renvoyer le lien.",
  account_suspended: "Ce compte est suspendu. Les données de votre foyer sont conservées.",
  staff_access_disabled:
    "Ce compte a un rôle d’administration. La vérification en deux étapes n’est pas encore disponible : l’accès est désactivé pour le moment.",
  rate_limited: "Trop de tentatives. Pour protéger le compte, patientez un moment avant de réessayer.",
  reset_token_invalid: "Ce lien de réinitialisation n’est plus valable. Demandez-en un nouveau.",
  initial_household_exists: "Votre foyer existe déjà.",
  idempotency_key_reused: "Cette demande a déjà été envoyée avec d’autres informations. Rechargez la page puis réessayez.",
  unauthenticated: "Votre session a expiré. Reconnectez-vous pour continuer.",
  origin_required: "La demande n’a pas pu être vérifiée. Rechargez la page puis réessayez.",
  origin_mismatch: "La demande n’a pas pu être vérifiée. Rechargez la page puis réessayez.",
};

export const NETWORK_ERROR = "Connexion impossible pour le moment. Vérifiez votre réseau puis réessayez ; rien de ce que vous avez saisi n’a été perdu.";
export const GENERIC_ERROR = "Un problème est survenu. Réessayez dans un instant ; rien de ce que vous avez saisi n’a été perdu.";

/** Sign-out failures: the session may still be open, so never claim a disconnection. */
export const SIGN_OUT_ERRORS = {
  network: "La déconnexion n’a pas pu être envoyée. Vérifiez votre réseau puis réessayez : vous êtes peut-être encore connecté·e.",
  rate_limited: "Trop de tentatives de déconnexion. Patientez une minute puis réessayez : vous êtes encore connecté·e.",
  other: "La déconnexion n’a pas abouti. Réessayez dans un instant : vous êtes peut-être encore connecté·e.",
} as const;

export function messageFor(code: string | undefined | null): string {
  if (!code) return GENERIC_ERROR;
  return MESSAGES[code as ProblemCode] ?? GENERIC_ERROR;
}

export function maskEmail(email: string): string {
  const [local = "", domain = ""] = email.split("@");
  return `${local.charAt(0)}•••@${domain}`;
}

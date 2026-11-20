/**
 * Version identifier of the published privacy notice and terms (src/components/legal/LegalContent.tsx). A sign-up must
 * carry exactly this value in its consent (src/shared/contracts/auth.ts), and the server records it with the consent in
 * the append-only audit log: change it with every material change of the notices, so each consent names what was read.
 */
export const LEGAL_NOTICE_VERSION = "2026-11-20";

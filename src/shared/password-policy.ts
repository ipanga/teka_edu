/**
 * Teka password policy (Phase 2B proposal, implemented in Phase 3A).
 *
 * - 15 to 128 characters counted in Unicode code points (not UTF-16 units), after
 *   NFKC normalisation; passphrases, paste and password managers are welcome;
 * - not only whitespace; no composition rules and no rotation;
 * - a LOCAL blocklist of common values and context words (service name, the e-mail
 *   local part, repetitions and keyboard/number sequences). No third-party lookup.
 *
 * Follows NIST SP 800-63B-4 password requirements as cited in the design documents;
 * this is not a claim of NIST conformance. Hashing stays inside Better Auth.
 *
 * The same functions run in the browser (live hints) and on the server (authoritative).
 */

export const PASSWORD_MIN_CODE_POINTS = 15;
export const PASSWORD_MAX_CODE_POINTS = 128;
/**
 * Library limits (UTF-16 code units, as counted by Better Auth). A password that passes
 * the Teka policy always passes them: >= 15 code points implies >= 15 units, and
 * <= 128 code points implies <= 256 units.
 */
export const LIBRARY_MIN_PASSWORD_LENGTH = PASSWORD_MIN_CODE_POINTS;
export const LIBRARY_MAX_PASSWORD_LENGTH = PASSWORD_MAX_CODE_POINTS * 2;

export type PasswordIssue = "too_short" | "too_long" | "blank" | "blocklisted";

/** Normalisation applied before the policy check and before the library hashes or verifies. */
export function normalizePassword(password: string): string {
  return password.normalize("NFKC");
}

export function codePointLength(value: string): number {
  let n = 0;
  for (const _ of value) n++;
  return n;
}

/**
 * Small project-curated starter list of common long passwords and phrases (French and
 * English). It is not a breached-password corpus; see docs/phase3a/SECURITY.md.
 * Entries are compared after lowercasing and removing spaces, punctuation and symbols.
 */
const COMMON = new Set(
  [
    "passwordpassword", "password12345678", "password123456789", "passwordpassword1", "mypasswordismypassword",
    "motdepassemotdepasse", "motdepasse12345678", "motdepasse123456789", "monmotdepasse1234", "monmotdepasseestsecret",
    "jesuisunmotdepasse", "cestmonmotdepasse", "bonjourbonjour1", "bonjourbonjourbonjour", "bonjourtoutlemonde",
    "jetaimejetaime", "jetaimejetaimejetaime", "jetaimemamanpapa", "iloveyouiloveyou", "iloveyouforever",
    "letmeinletmein", "welcomewelcome1", "welcometothejungle", "changemechangeme", "administrateur123",
    "administrator123", "adminadminadmin1", "secretsecretsecret", "trustno1trustno1", "dragondragondragon",
    "qwertyqwertyqwerty", "azertyazertyazerty", "123456789012345", "1234567890123456", "12345678901234567890",
    "098765432109876", "111111111111111", "000000000000000", "abcdefghijklmnop", "abcdefghijklmnopqrstuvwxyz",
    "correcthorsebatterystaple", "thequickbrownfoxjumpsoverthelazydog", "lesanglotslongsdesviolons",
    "unedeuxtroisquatrecinq", "undeuxtroisquatrecinq", "undeuxtroisquatrecinqsix", "onetwothreefourfive",
    "onetwothreefourfivesix", "footballfootball", "soleilsoleilsoleil", "princessprincess", "sunshinesunshine",
    "kinshasakinshasa", "lubumbashi12345", "congokinshasa2026", "republiquedemocratiqueducongo",
  ].map((s) => s.toLowerCase()),
);

const SEQUENCES = [
  "abcdefghijklmnopqrstuvwxyz",
  "qwertyuiopasdfghjklzxcvbnm",
  "azertyuiopqsdfghjklmwxcvbn",
  "0123456789012345678901234567890",
];

function compactForm(value: string): string {
  return value.toLowerCase().replace(/[\s\p{P}\p{S}]/gu, "");
}

/** Lowercased, whitespace removed, every other character kept (symbols and emoji included). */
function repetitionForm(value: string): string {
  return value.toLowerCase().replace(/\s/gu, "");
}

/**
 * A trivial repetition: one block of 1 to 4 characters repeated at least three times,
 * optionally followed by at most two extra characters ("!!!!!!!!!!!!!!!",
 * "abababababababab", "aaaaaaaaaaaaaaa1"). Counted in code points. This is not a
 * composition rule: a long, non-periodic value over a small alphabet is accepted.
 */
function isRepetition(value: string): boolean {
  const chars = Array.from(value);
  for (let unit = 1; unit <= 4; unit++) {
    if (chars.length < unit * 3) break;
    let periodic = unit;
    while (periodic < chars.length && chars[periodic] === chars[periodic % unit]) periodic++;
    if (periodic >= unit * 3 && chars.length - periodic <= 2) return true;
  }
  return false;
}

function isSequence(compact: string): boolean {
  if (compact.length < 8) return false;
  return SEQUENCES.some((seq) => {
    const doubled = seq + seq;
    const reversed = Array.from(doubled).reverse().join("");
    return doubled.includes(compact) || reversed.includes(compact);
  });
}

/**
 * The service name (with digits) making up most of the password, e.g. "TekaEdu2026!!".
 * Applies only when the service name is actually present.
 */
function mostlyServiceName(compact: string): boolean {
  if (!compact.includes("teka")) return false;
  const rest = compact.replace(/tekaedu|teka|edu|\d/g, "");
  return rest.length < 8;
}

function containsEmailLocalPart(compact: string, email?: string): boolean {
  if (!email) return false;
  const local = compactForm(email.split("@")[0] ?? "");
  return local.length >= 4 && compact.includes(local);
}

export function isBlocklisted(normalizedPassword: string, email?: string): boolean {
  const lower = normalizedPassword.toLowerCase();
  const compact = compactForm(normalizedPassword);
  if (COMMON.has(lower) || COMMON.has(compact)) return true;
  // Repetition is checked on the original characters too, so symbol-only or emoji-only
  // repetitions (which the compact form erases) are caught.
  if (isRepetition(repetitionForm(normalizedPassword))) return true;
  if (compact.length === 0) return false; // varied symbols only: no word, sequence or context to match
  return isRepetition(compact) || isSequence(compact) || mostlyServiceName(compact) || containsEmailLocalPart(compact, email);
}

/**
 * Returns the policy issues for a password (empty array = acceptable).
 * `email` adds the e-mail local part as a context word when known.
 */
export function checkPassword(password: string, context: { email?: string } = {}): PasswordIssue[] {
  const normalized = normalizePassword(password);
  const length = codePointLength(normalized);
  const issues: PasswordIssue[] = [];
  if (normalized.trim().length === 0) {
    issues.push(length === 0 ? "too_short" : "blank");
    return issues;
  }
  if (length < PASSWORD_MIN_CODE_POINTS) issues.push("too_short");
  if (length > PASSWORD_MAX_CODE_POINTS) issues.push("too_long");
  if (issues.length === 0 && isBlocklisted(normalized, context.email)) issues.push("blocklisted");
  return issues;
}

/** Live checklist state for the registration / reset forms. */
export function passwordChecklist(password: string, email?: string) {
  const normalized = normalizePassword(password);
  const length = codePointLength(normalized);
  return {
    min: length >= PASSWORD_MIN_CODE_POINTS,
    max: length <= PASSWORD_MAX_CODE_POINTS,
    notBlank: normalized.trim().length > 0,
    notCommon: normalized.length > 0 && !isBlocklisted(normalized, email),
  };
}

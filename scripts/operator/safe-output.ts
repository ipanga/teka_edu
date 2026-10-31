/**
 * Phase 3E (Native05b gate item 6): the ONLY failure output of the new operator commands
 * (provision-editorial, seal-purpose, prepare-rehearsal-db).
 *
 * An error object can carry private data in its message, cause, detail, stack, query text or
 * parameters: a DrizzleQueryError's message embeds the bound parameters (Root's pure Drizzle
 * characterisation showed the typed account address there), a pg error carries `detail`, `where` and
 * the failing values, and a connection error can name the URL. So NOTHING of the error's own text is
 * ever printed. A failure prints:
 *   - a KNOWN refusal: its allow-listed code and the command's own STATIC message for that code;
 *   - anything else: "unexpected_error", plus at most the 5-character SQLSTATE class of a database
 *     error (non-secret, useful to an operator), never the message.
 * The static tables are authored in the commands (never derived from the error).
 */

export type FailureMessages = Readonly<Record<string, string>>;

const CODE = /^[a-z][a-z0-9_]{0,63}$/;
const SQLSTATE = /^[0-9A-Z]{5}$/;

/** Node's own argument-parser failures (their messages echo the offending argument). */
export function parseArgsCode(e: unknown): string | null {
  const c = (e as { code?: unknown } | null)?.code;
  return typeof c === "string" && c.startsWith("ERR_PARSE_ARGS_") ? "invalid_arguments" : null;
}

/** The SQLSTATE of a database error anywhere in the cause chain (Drizzle wraps pg errors), or null. */
export function sqlStateOf(e: unknown): string | null {
  for (let cur: unknown = e, depth = 0; cur !== null && typeof cur === "object" && depth < 5; cur = (cur as { cause?: unknown }).cause, depth++) {
    const c = (cur as { code?: unknown }).code;
    if (typeof c === "string" && SQLSTATE.test(c)) return c;
  }
  return null;
}

/**
 * The one line printed for a failure. `refusalCode` maps the command's own refusal classes to their
 * code (null for anything else); only a code present in `messages` is printed, with its static text.
 */
export function safeFailureLine(command: string, e: unknown, refusalCode: (e: unknown) => string | null, messages: FailureMessages): string {
  const code = refusalCode(e) ?? parseArgsCode(e);
  if (code !== null && CODE.test(code) && Object.hasOwn(messages, code)) return `[${command}] refused (${code}): ${messages[code]}`;
  const state = sqlStateOf(e);
  return `[${command}] failed (unexpected_error${state ? `, sqlstate ${state}` : ""}): the error details are withheld because they can contain the account address, query parameters or connection data.`;
}

/** Messages every command shares (static text only). */
export const COMMON_MESSAGES: FailureMessages = {
  invalid_arguments: "Unknown or malformed arguments (see the usage line at the top of the command file).",
  local_guard: "The database URL or environment is not an allowed local target for this command.",
  migrator_url_required: "DATABASE_MIGRATOR_URL is required (run the command through the E tools service).",
  admin_url_required: "DATABASE_ADMIN_URL is required (run the command through the E tools service).",
  cancelled: "Cancelled at the terminal; nothing was sent to the database by this run.",
  tty_required: "Run this command in an interactive terminal: the address is typed, never passed as an argument or piped.",
};

/**
 * Phase 4 Stage 4.0 (native01): the two privacy corrections of the LOCAL fictional-only operator
 * command `operator:authorize-mfa-replacement`, as PURE unit tests (no database, no terminal):
 *
 *   1. the account address and its confirmation come ONLY from the masked terminal prompt: the former
 *      --email / --confirm flags are refused before parsing (never echoed), arguments are strict, the
 *      metadata may not carry an address, and Ctrl+C / end of input cancel;
 *   2. a failure prints ONLY the allow-listed static line of safe-output.ts (never an error's message,
 *      cause, detail, stack, query, parameters or URL).
 *
 * The library's own behaviour is unchanged: its exported contract and transaction body are pinned byte
 * for byte to the accepted Phase 3E text, and its pre-database refusals are exercised for real (they
 * all happen before any connection is attempted).
 *
 * Every fictional value that must never be printed is declared (registered) here BEFORE any assertion,
 * and every printed line is checked against all of them.
 */
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import path from "node:path";
import { PassThrough, Writable } from "node:stream";
import { DrizzleQueryError } from "drizzle-orm/errors";
import { describe, expect, it } from "vitest";
import {
  AUTHORIZE_MFA_MESSAGES,
  authorizeAddressQuestions,
  authorizeMfaReplacement,
  AuthorizeRefused,
  authorizeRefusalCode,
  LEGACY_ADDRESS_FLAGS,
  parseAuthorizeArgs,
} from "../../scripts/operator/authorize-mfa-lib";
import { COMMON_MESSAGES, safeFailureLine } from "../../scripts/operator/safe-output";
import { askAll, InputCancelled } from "../../scripts/operator/tty";
import { LocalGuardError } from "@/server/config/local-guards";

/* ----------------------------------------------- registered fictional values (never printed) */
const FICTIONAL_ADDRESS = "adulte.sentinelle.n01@exemple.test";
const GENUINE_SHAPED_ADDRESS = "proprietaire.sentinelle.n01@domaine.invalid";
const DB_PASSWORD = "Pw-sentinelle-n01-7Hq2xV";
const MIGRATOR_URL = `postgres://teka_migrator:${DB_PASSWORD}@localhost:1/teka_test_native01`;
const REGISTERED = [FICTIONAL_ADDRESS, GENUINE_SHAPED_ADDRESS, DB_PASSWORD, "sentinelle"] as const;

const never = (s: string) => {
  expect(REGISTERED.map((v) => [v, s.includes(v)])).toEqual(REGISTERED.map((v) => [v, false]));
  expect([s.includes("postgres://"), /\bselect\b/i.test(s), s.includes("@")]).toEqual([false, false, false]);
};
const line = (e: unknown) => safeFailureLine("authorize-mfa", e, authorizeRefusalCode, AUTHORIZE_MFA_MESSAGES);
const caught = (f: () => unknown): unknown => {
  try {
    f();
  } catch (e) {
    return e;
  }
  throw new Error("expected a refusal");
};
const rejected = async (p: Promise<unknown>): Promise<unknown> =>
  p.then(
    () => {
      throw new Error("expected a refusal");
    },
    (e: unknown) => e,
  );

const ROOT = path.resolve(import.meta.dirname, "../..");
const read = (p: string) => readFileSync(path.join(ROOT, p), "utf8");
const LIB = "scripts/operator/authorize-mfa-lib.ts";
const CLI = "scripts/operator/authorize-mfa-replacement.ts";

/* ------------------------------------------------------------------ correction 2: safe output */
describe("correction 2: a failure prints only the allow-listed static line", () => {
  it("every refusal code thrown by the library or its CLI has a static message (incl. the shared codes)", () => {
    const thrown = [...(read(LIB) + read(CLI)).matchAll(/new AuthorizeRefused\("([a-z_]+)"/g)].map((m) => m[1]!);
    expect([...new Set(thrown)].sort()).toEqual(
      [
        "address_argument_refused",
        "adult_not_active",
        "adult_not_found",
        "adult_not_verified",
        "confirmation_mismatch",
        "invalid_duration",
        "metadata_contains_address",
        "migrator_url_required",
        "missing_arguments",
        "no_factor",
        "not_fictional",
        "operator_required",
        "reason_required",
        "tty_required",
      ].sort(),
    );
    for (const c of new Set(thrown)) expect([c, Object.hasOwn(AUTHORIZE_MFA_MESSAGES, c)]).toEqual([c, true]);
    for (const c of ["tty_required", "migrator_url_required", "cancelled", "local_guard", "invalid_arguments"]) {
      expect([c, AUTHORIZE_MFA_MESSAGES[c] === COMMON_MESSAGES[c]]).toEqual([c, true]);
    }
    // No stale entry: every command-specific message is actually thrown somewhere.
    for (const c of Object.keys(AUTHORIZE_MFA_MESSAGES).filter((k) => !Object.hasOwn(COMMON_MESSAGES, k))) expect([c, thrown.includes(c)]).toEqual([c, true]);
    // The static texts themselves never carry an address or a URL.
    for (const t of Object.values(AUTHORIZE_MFA_MESSAGES)) never(t);
  });

  it("a known refusal prints its code and the STATIC table text, never the constructed message", () => {
    for (const c of Object.keys(AUTHORIZE_MFA_MESSAGES)) {
      const l = line(new AuthorizeRefused(c, `refused for ${GENUINE_SHAPED_ADDRESS} / ${FICTIONAL_ADDRESS} via ${MIGRATOR_URL}`));
      expect(l).toBe(`[authorize-mfa] refused (${c}): ${AUTHORIZE_MFA_MESSAGES[c]}`);
      never(l);
    }
  });

  it("an unknown or malformed refusal code is an unexpected error (no code text, no message)", () => {
    for (const c of ["weird_code", `x ${FICTIONAL_ADDRESS}`, "Upper_Case", ""]) {
      const l = line(new AuthorizeRefused(c, FICTIONAL_ADDRESS));
      expect([c, l]).toEqual([c, "[authorize-mfa] failed (unexpected_error): the error details are withheld because they can contain the account address, query parameters or connection data."]);
      never(l);
    }
    // Shared safe-output rule (unchanged): a code of exactly 5 characters [0-9A-Z] is reported as an
    // SQLSTATE class, and nothing longer or with another character ever is (so never an address).
    expect(line(new AuthorizeRefused("UPPER", FICTIONAL_ADDRESS))).toContain("failed (unexpected_error, sqlstate UPPER)");
    for (const c of ["UPPERX", "UPPE", "Up@er", "U PER"]) expect([c, line(new AuthorizeRefused(c, FICTIONAL_ADDRESS)).includes("sqlstate")]).toEqual([c, false]);
  });

  it("a DrizzleQueryError carrying the bound address and its pg cause: only unexpected_error and the SQLSTATE", () => {
    const pgError = Object.assign(new Error(`duplicate key; Key (email)=(${FICTIONAL_ADDRESS})`), { code: "23505", detail: `Key (email)=(${FICTIONAL_ADDRESS})`, where: GENUINE_SHAPED_ADDRESS });
    const e = new DrizzleQueryError("select id, status, email_verified from auth_user where email = $1 for no key update", [FICTIONAL_ADDRESS], pgError);
    expect(e.message).toContain(FICTIONAL_ADDRESS); // the hazard the correction removes
    const l = line(e);
    expect(l).toBe("[authorize-mfa] failed (unexpected_error, sqlstate 23505): the error details are withheld because they can contain the account address, query parameters or connection data.");
    never(l);
  });

  it("connection errors, stacks, causes and non-errors are withheld", () => {
    for (const e of [
      new Error(`connect ECONNREFUSED ${MIGRATOR_URL}`),
      new TypeError(`bad ${DB_PASSWORD}`),
      Object.assign(new Error("x"), { stack: `${MIGRATOR_URL}\n at y`, cause: new Error(GENUINE_SHAPED_ADDRESS) }),
      new Error("authorisation not created", { cause: { code: "23514", detail: FICTIONAL_ADDRESS } }),
      FICTIONAL_ADDRESS,
      { message: GENUINE_SHAPED_ADDRESS, code: FICTIONAL_ADDRESS },
      null,
      undefined,
    ]) {
      const l = line(e);
      expect(l).toContain("unexpected_error");
      never(l);
    }
  });

  it("the local guard and terminal cancellation are mapped to their shared static lines", () => {
    expect(line(new LocalGuardError(`DATABASE_MIGRATOR_URL ${MIGRATOR_URL} is not local`))).toBe(`[authorize-mfa] refused (local_guard): ${COMMON_MESSAGES.local_guard}`);
    expect(line(new InputCancelled())).toBe(`[authorize-mfa] refused (cancelled): ${COMMON_MESSAGES.cancelled}`);
  });

  it("the CLI prints no error text of its own: one catch through safeFailureLine, no raw error fields", () => {
    const src = read(CLI);
    expect(/\.message|\.stack|\.detail|\.cause|console\.\w+\(e\b|String\(e\)|JSON\.stringify\(e\)|e instanceof Error/.test(src)).toBe(false);
    expect(src).toContain("main().catch((e: unknown) => {\n  console.error(safeFailureLine(\"authorize-mfa\", e, authorizeRefusalCode, AUTHORIZE_MFA_MESSAGES));\n  process.exit(2);\n});");
    expect(src.match(/console\.error\(/g)).toHaveLength(1);
    // A missing migrator URL is a typed refusal (formerly a raw Error message).
    expect(src).not.toMatch(/throw new Error\(/);
  });
});

/* --------------------------------------------------- correction 1: address only from the TTY */
describe("correction 1: the address is never an argument; strict arguments", () => {
  const base = ["--reason", "Identité vérifiée hors système (test)", "--operator", "operateur-local"];

  it("the legacy --email / --confirm flags are refused FIRST in every form, without echoing the value", () => {
    expect([...LEGACY_ADDRESS_FLAGS]).toEqual(["--email", "--confirm"]);
    for (const args of [
      ["--email", FICTIONAL_ADDRESS, ...base],
      [`--email=${FICTIONAL_ADDRESS}`, ...base],
      [...base, "--execute", "--confirm", FICTIONAL_ADDRESS],
      [...base, `--confirm=${GENUINE_SHAPED_ADDRESS}`],
      ["--email"],
      // Refused as an address flag even next to an unknown flag (never reaches the parser).
      ["--bogus", "--email", GENUINE_SHAPED_ADDRESS],
    ]) {
      const e = caught(() => parseAuthorizeArgs(args));
      expect([args.length, authorizeRefusalCode(e)]).toEqual([args.length, "address_argument_refused"]);
      const l = line(e);
      expect(l).toBe(`[authorize-mfa] refused (address_argument_refused): ${AUTHORIZE_MFA_MESSAGES.address_argument_refused}`);
      never(l);
    }
  });

  it("positionals, unknown flags and malformed values are Node parse errors, printed as invalid_arguments without the value", () => {
    for (const args of [[...base, FICTIONAL_ADDRESS], [...base, `--mail=${FICTIONAL_ADDRESS}`], [...base, "--to", GENUINE_SHAPED_ADDRESS], [...base, "--execute=yes"], [...base, "--", FICTIONAL_ADDRESS]]) {
      const l = line(caught(() => parseAuthorizeArgs(args)));
      expect([args.at(-1), l]).toEqual([args.at(-1), `[authorize-mfa] refused (invalid_arguments): ${COMMON_MESSAGES.invalid_arguments}`]);
      never(l);
    }
  });

  it("--reason and --operator are required and may not carry an address (they are stored in the audit record)", () => {
    for (const args of [[], ["--reason", "x"], ["--operator", "y"], ["--reason", "", "--operator", "y"]]) {
      expect(authorizeRefusalCode(caught(() => parseAuthorizeArgs(args)))).toBe("missing_arguments");
    }
    for (const args of [
      ["--reason", `vérifié pour ${FICTIONAL_ADDRESS}`, "--operator", "op"],
      ["--reason", "vérifié", "--operator", GENUINE_SHAPED_ADDRESS],
    ]) {
      const l = line(caught(() => parseAuthorizeArgs(args)));
      expect(l).toBe(`[authorize-mfa] refused (metadata_contains_address): ${AUTHORIZE_MFA_MESSAGES.metadata_contains_address}`);
      never(l);
    }
  });

  it("valid arguments: dry run by default, --execute and --hours passed through unchanged", () => {
    expect(parseAuthorizeArgs(base)).toEqual({ reason: base[1], operator: base[3], hours: undefined, execute: false });
    expect(parseAuthorizeArgs([...base, "--execute", "--hours", "2"])).toEqual({ reason: base[1], operator: base[3], hours: "2", execute: true });
  });

  it("the CLI reads the address only from askAll after a TTY check; no address option, environment variable or pipe", () => {
    const src = read(CLI);
    const at = (s: string) => {
      const i = src.indexOf(s);
      expect([s, i >= 0]).toEqual([s, true]);
      return i;
    };
    const order = [
      at("const args = parseAuthorizeArgs(process.argv.slice(2));"),
      at("if (!process.stdin.isTTY || !process.stdout.isTTY) throw new AuthorizeRefused(\"tty_required\""),
      at("throw new AuthorizeRefused(\"migrator_url_required\""),
      at("const [email = \"\", confirm] = await askAll(authorizeAddressQuestions(args.execute));"),
      at("await authorizeMfaReplacement({"),
    ];
    expect(order).toEqual([...order].sort((a, b) => a - b));
    expect(src).not.toMatch(/parseArgs\(|values\.email|values\.confirm|email:\s*\{\s*type|confirm:\s*\{\s*type/);
    expect(src).not.toMatch(/process\.env\.[A-Z_]*(EMAIL|ADDRESS|CONFIRM|ACCOUNT)/);
    expect(src).not.toMatch(/readFileSync|process\.stdin\.(on|read|pipe)|createInterface/);
    // The outcome line prints the library's outcome only (ids, counts, times; never the address).
    expect(src).toContain("console.info(`[authorize-mfa] ${JSON.stringify(outcome)}`);");
  });

  it("the questions are masked: one for a dry run, the address and its re-typing for --execute", () => {
    expect(authorizeAddressQuestions(false).map((q) => q.hidden)).toEqual([true]);
    expect(authorizeAddressQuestions(true).map((q) => q.hidden)).toEqual([true, true]);
    for (const q of authorizeAddressQuestions(true)) never(q.text);
  });
});

/* ------------------------------------------------------------- the masked terminal (askAll) */
describe("masked entry, Ctrl+C and end of input (in-memory terminal, the CLI's own questions)", () => {
  /** Drives askAll: each answer is typed when its prompt appears; `end` closes the input instead. */
  async function drive(questions: { text: string; hidden: boolean }[], typed: (string | { end: true })[]): Promise<{ answers: string[] | Error; output: string }> {
    const input = new PassThrough();
    let output = "";
    let next = 0;
    let from = 0;
    const out = new Writable({
      write(chunk: Buffer, _enc, cb) {
        output += chunk.toString("utf8");
        // eslint-disable-next-line no-control-regex
        const plain = output.replace(/\u001b\[[0-9;]*[A-Za-z]/g, "");
        const at = next < questions.length && next < typed.length ? plain.indexOf(questions[next]!.text, from) : -1;
        if (at >= 0) {
          from = at + questions[next]!.text.length;
          const t = typed[next++]!;
          setImmediate(() => (typeof t === "string" ? input.write(t) : input.end()));
        }
        cb();
      },
    });
    try {
      return { answers: await askAll(questions, { input, output: out }), output };
    } catch (e) {
      return { answers: e as Error, output };
    }
  }

  it("--execute: the address and its confirmation are returned but never echoed; the prompts stay visible", async () => {
    const qs = authorizeAddressQuestions(true);
    const r = await drive(qs, [`${FICTIONAL_ADDRESS}\r`, `${FICTIONAL_ADDRESS}\r`]);
    expect(r.answers).toEqual([FICTIONAL_ADDRESS, FICTIONAL_ADDRESS]);
    for (const q of qs) expect(r.output).toContain(q.text);
    never(r.output);
  });

  it("Ctrl+C during the masked address cancels (nothing returned, nothing echoed, static line)", async () => {
    const r = await drive(authorizeAddressQuestions(false), [`${GENUINE_SHAPED_ADDRESS.slice(0, 12)}\u0003`]);
    expect(r.answers).toBeInstanceOf(InputCancelled);
    expect(r.output).not.toContain(GENUINE_SHAPED_ADDRESS.slice(0, 12));
    expect(line(r.answers)).toBe(`[authorize-mfa] refused (cancelled): ${COMMON_MESSAGES.cancelled}`);
  });

  it("end of input (EOF) before the confirmation cancels with the same static line", async () => {
    const r = await drive(authorizeAddressQuestions(true), [`${FICTIONAL_ADDRESS}\r`, { end: true }]);
    expect(r.answers).toBeInstanceOf(InputCancelled);
    never(r.output);
    expect(line(r.answers)).toContain("refused (cancelled)");
  });
});

/* ------------------------------------------------------------- library behaviour unchanged */
describe("the library's behaviour is unchanged (contract and transaction pinned; pre-database refusals real)", () => {
  it("MAX_AUTHORIZATION_HOURS .. the end of authorizeMfaReplacement is byte-identical to the accepted Phase 3E text", () => {
    const text = read(LIB);
    const start = "export const MAX_AUTHORIZATION_HOURS = 24;";
    const end = "\n  return outcome;\n}\n";
    expect([text.split(start).length, text.split(end).length]).toEqual([2, 2]);
    const slice = text.slice(text.indexOf(start), text.indexOf(end) + end.length);
    // SHA-256 of the same slice in the accepted commit fd57f3f (whole file 3b4f2424…).
    expect(createHash("sha256").update(slice).digest("hex")).toBe("5deb63b5390cf14301e84caa5938d55d131d90aab68b69b4e6b3aa3f5b78d78f");
    // The fictional-only rule and the confirmation rule are part of that unchanged text.
    expect(slice).toContain('if (!/^[^\\s@]+@[^\\s@]+\\.test$/.test(email)) throw new AuthorizeRefused("not_fictional"');
    expect(slice).toContain('throw new AuthorizeRefused("confirmation_mismatch"');
  });

  const input = { migratorUrl: MIGRATOR_URL, reason: "Identité vérifiée hors système (test)", operator: "operateur-local", execute: false };

  it("pre-database refusals of the real library (no connection is attempted) print only static lines", async () => {
    // Port 1 is never contacted: every case below is refused before client.connect().
    const cases: [Parameters<typeof authorizeMfaReplacement>[0], string][] = [
      [{ ...input, email: GENUINE_SHAPED_ADDRESS }, "not_fictional"],
      [{ ...input, email: FICTIONAL_ADDRESS, execute: true, confirm: GENUINE_SHAPED_ADDRESS }, "confirmation_mismatch"],
      [{ ...input, email: FICTIONAL_ADDRESS, execute: true }, "confirmation_mismatch"],
      [{ ...input, email: FICTIONAL_ADDRESS, hours: 25 }, "invalid_duration"],
      [{ ...input, email: FICTIONAL_ADDRESS, reason: " " }, "reason_required"],
      [{ ...input, email: FICTIONAL_ADDRESS, operator: "" }, "operator_required"],
      [{ ...input, email: FICTIONAL_ADDRESS, migratorUrl: `postgres://teka_migrator:${DB_PASSWORD}@db.example.org:5432/teka_dev` }, "local_guard"],
      [{ ...input, email: FICTIONAL_ADDRESS, migratorUrl: `postgres://teka_app:${DB_PASSWORD}@localhost:1/teka_test_native01` }, "local_guard"],
    ];
    for (const [i, want] of cases) {
      const e = await rejected(authorizeMfaReplacement(i));
      const l = line(e);
      expect([want, authorizeRefusalCode(e), l]).toEqual([want, want, `[authorize-mfa] refused (${want}): ${AUTHORIZE_MFA_MESSAGES[want]}`]);
      never(l);
    }
  });
});

/**
 * Phase 3D.1 EXTERNAL-DELIVERY NETWORK GUARD (Vitest setup file of the unit and integration
 * projects). No test may reach the Resend API or any other non-local host: `fetch` and TCP
 * connections are allowed only to loopback and to the local Compose service names (db,
 * mailpit), and Unix socket paths. Anything else throws before a byte leaves the process, and
 * the attempt is counted (`externalAttempts()`), so a test can also prove that nothing was tried.
 *
 * TCP: every client socket of Node (net.connect / net.createConnection, tls.connect, http /
 * https agents, undici's connector behind fetch, redirects included) ends in
 * net.Socket.prototype.connect, which this guard wraps. Node's own wrappers pass their
 * arguments ALREADY NORMALIZED as one array ([options, callback]); a direct call passes
 * (options | port[, host] | path[, callback]). Both forms are classified by `connectTarget`;
 * any form it does not recognise is REFUSED (fail closed). Root's probe
 * (codex-d1-network-guard-probe.json) showed that the first version ignored the normalized
 * array and let net.createConnection through; tests/unit/network-guard.test.ts is its regression.
 *
 * Tests that exercise the real Resend SDK replace `fetch` with an in-memory fake
 * (vi.stubGlobal); restoring the globals restores this guard.
 */
import net from "node:net";

const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1", "::1", "[::1]", "db", "mailpit"]);

type Connect = (this: net.Socket, ...a: unknown[]) => net.Socket;
/** Process-global (one guard per process, whichever module instance installed it). */
const KEY = Symbol.for("teka.test.network-guard");
type GuardState = { underlying: Connect; attempts: number };
type G = typeof globalThis & { [KEY]?: GuardState };

export function externalAttempts(): number {
  return (globalThis as G)[KEY]?.attempts ?? 0;
}

export function isLocalHost(host: string): boolean {
  return LOCAL_HOSTS.has(host.toLowerCase());
}

/** Where a Socket#connect call would go: a local TCP host, a Unix socket path, or refused. */
export type ConnectTarget = { kind: "tcp"; host: string } | { kind: "path" } | { kind: "refused" };

const isPortLike = (v: unknown) => (typeof v === "number" && Number.isInteger(v)) || (typeof v === "string" && /^\d+$/.test(v));

function fromOptions(o: unknown): ConnectTarget {
  if (typeof o !== "object" || o === null || Array.isArray(o)) return { kind: "refused" };
  const opt = o as { host?: unknown; path?: unknown; port?: unknown };
  // Node: a `path` makes it a pipe / Unix socket, whatever else is given.
  if (opt.path !== undefined && opt.path !== null) return typeof opt.path === "string" && opt.path.length > 0 ? { kind: "path" } : { kind: "refused" };
  if (opt.host === undefined || opt.host === null) return isPortLike(opt.port) ? { kind: "tcp", host: "localhost" } : { kind: "refused" };
  return typeof opt.host === "string" ? { kind: "tcp", host: opt.host } : { kind: "refused" };
}

/** Classifies the arguments of net.Socket.prototype.connect, normalized or not; unknown forms are refused. */
export function connectTarget(args: readonly unknown[]): ConnectTarget {
  const first = args[0];
  // Node's internal normalized form: [[options, callback]] (net.connect, tls.connect, agents, undici).
  if (Array.isArray(first)) return first.length >= 1 && first.length <= 2 ? fromOptions(first[0]) : { kind: "refused" };
  if (typeof first === "object" && first !== null) return fromOptions(first);
  if (isPortLike(first)) {
    const host = args[1];
    if (host === undefined || typeof host === "function") return { kind: "tcp", host: "localhost" };
    return typeof host === "string" ? { kind: "tcp", host } : { kind: "refused" };
  }
  if (typeof first === "string" && first.length > 0) return { kind: "path" };
  return { kind: "refused" };
}

function refuse(): never {
  const guard = (globalThis as G)[KEY];
  if (guard) guard.attempts += 1;
  throw new Error("external network refused by the test guard");
}

if (!(globalThis as G)[KEY]) {
  const guard: GuardState = { underlying: Reflect.get(net.Socket.prototype, "connect") as Connect, attempts: 0 };
  (globalThis as G)[KEY] = guard;
  const realFetch = globalThis.fetch.bind(globalThis);
  const guardedFetch: typeof fetch = (input, init) => {
    try {
      const url = new URL(typeof input === "string" ? input : input instanceof URL ? input.href : input.url);
      if (!isLocalHost(url.hostname)) refuse();
    } catch (e) {
      // fetch rejects (never throws synchronously), like a refused connection would.
      return Promise.reject(e instanceof Error ? e : new Error("external network refused by the test guard"));
    }
    // A redirect to another host is a new connection: the TCP guard below refuses it.
    return realFetch(input, init);
  };
  globalThis.fetch = guardedFetch;

  const guardedConnect: Connect = function (this: net.Socket, ...args: unknown[]) {
    const target = connectTarget(args);
    if (target.kind === "refused" || (target.kind === "tcp" && !isLocalHost(target.host))) refuse();
    return guard.underlying.apply(this, args);
  };
  Reflect.set(net.Socket.prototype, "connect", guardedConnect);
}

/**
 * TEST-ONLY: replaces the connect function UNDER the guard (e.g. by a recorder that performs no
 * I/O), so a test can prove that a refused connection never reaches the transport. Returns the
 * function that restores the previous one.
 */
export function swapUnderlyingConnectForTests(replacement: Connect): () => void {
  const guard = (globalThis as G)[KEY];
  if (!guard) throw new Error("network guard not installed");
  const previous = guard.underlying;
  guard.underlying = replacement;
  return () => {
    guard.underlying = previous;
  };
}

/** The real connect under the guard (for a recorder that still lets LOCAL connections through). */
export function underlyingConnect(): Connect {
  const guard = (globalThis as G)[KEY];
  if (!guard) throw new Error("network guard not installed");
  return guard.underlying;
}

/**
 * Phase 3D.1 regression of Root D1-TEST-NETWORK-GUARD-NORMALIZED-ARGS
 * (codex-d1-network-guard-probe.json: net.createConnection passed Node's NORMALIZED argument
 * array to Socket#connect and bypassed the first guard).
 *
 * Method (like Root's probe, no external I/O at all): the connect function UNDER the guard is
 * replaced by a recorder. A refused connection must throw in the guard and never reach the
 * recorder; a local one (PostgreSQL, SMTP, a Unix socket) must reach it. The recorder either
 * performs no I/O at all, or (redirect test) forwards LOCAL connections only to the real connect.
 * One positive test keeps the real transport and only talks to its own loopback / Unix-socket
 * echo servers (what the PostgreSQL and SMTP clients of the integration suite need).
 * External names use the reserved `.invalid` TLD; nothing ever resolves or connects to them.
 */
import { mkdtemp, rm } from "node:fs/promises";
import http from "node:http";
import https from "node:https";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import tls from "node:tls";
import { afterEach, describe, expect, it } from "vitest";
import { connectTarget, externalAttempts, isLocalHost, swapUnderlyingConnectForTests, underlyingConnect } from "../support/network-guard";

const EXTERNAL = "api.resend.invalid";
type Seen = { shape: string[]; target: ReturnType<typeof connectTarget> };

let restore: (() => void) | null = null;
const opened: net.Socket[] = [];
afterEach(() => {
  restore?.();
  restore = null;
  for (const s of opened.splice(0)) s.destroy();
});

/** Replaces the underlying connect by a recorder that performs NO I/O (returns the socket unconnected). */
function recordOnly(): Seen[] {
  const seen: Seen[] = [];
  restore = swapUnderlyingConnectForTests(function (this: net.Socket, ...args: unknown[]) {
    seen.push({ shape: args.map((a) => (Array.isArray(a) ? "array" : typeof a)), target: connectTarget(args) });
    opened.push(this);
    return this;
  });
  return seen;
}

/** Expects `fn` to be refused by the guard: it throws (or errors) and the recorder saw nothing. */
async function refused(fn: () => unknown, seen: Seen[]): Promise<void> {
  const before = externalAttempts();
  const n = seen.length;
  let threw = false;
  try {
    const r = fn();
    if (r && typeof r === "object" && "on" in r && typeof r.on === "function") {
      // An http(s) request may report the refusal as an 'error' event instead of a throw.
      await new Promise<void>((resolve) => {
        (r as http.ClientRequest).on("error", () => resolve());
        (r as http.ClientRequest).end();
        setTimeout(resolve, 200);
      });
      (r as http.ClientRequest).destroy();
    } else if (r instanceof net.Socket) opened.push(r);
  } catch {
    threw = true;
  }
  expect([threw || externalAttempts() > before, seen.length - n]).toEqual([true, 0]);
  expect(externalAttempts()).toBeGreaterThan(before);
}

describe("connectTarget (pure classification, fail closed)", () => {
  it("direct and normalized forms; unknown forms are refused", () => {
    const tcp = (host: string): ReturnType<typeof connectTarget> => ({ kind: "tcp", host });
    const cases: [unknown[], ReturnType<typeof connectTarget>][] = [
      [[{ host: EXTERNAL, port: 443 }], tcp(EXTERNAL)],
      [[[{ host: EXTERNAL, port: 443 }, null]], tcp(EXTERNAL)],
      [[[{ host: "127.0.0.1", port: 5432 }, () => undefined]], tcp("127.0.0.1")],
      [[[{ port: 1025 }, null]], tcp("localhost")],
      [[[{ path: "/tmp/.s.PGSQL.5432" }, null]], { kind: "path" }],
      [[{ path: "/tmp/x.sock", host: EXTERNAL }], { kind: "path" }],
      [[5432, "db"], tcp("db")],
      [["5432", EXTERNAL], tcp(EXTERNAL)],
      [[1025], tcp("localhost")],
      [[1025, () => undefined], tcp("localhost")],
      [["/var/run/postgresql/.s.PGSQL.5432"], { kind: "path" }],
      // Unrecognised or malformed: refused.
      [[], { kind: "refused" }],
      [[undefined], { kind: "refused" }],
      [[null], { kind: "refused" }],
      [[{}], { kind: "refused" }],
      [[{ host: 5, port: 443 }], { kind: "refused" }],
      [[{ path: 7 }], { kind: "refused" }],
      [[{ path: "" }], { kind: "refused" }],
      [[[]], { kind: "refused" }],
      [[[1, 2, 3]], { kind: "refused" }],
      [[["not-options", null]], { kind: "refused" }],
      [[[[{ host: "127.0.0.1", port: 1 }]]], { kind: "refused" }],
      [[443, 12], { kind: "refused" }],
      [[Symbol("x")], { kind: "refused" }],
      [[""], { kind: "refused" }],
    ];
    for (const [args, want] of cases) expect([args, connectTarget(args)]).toEqual([args, want]);
    expect(["localhost", "127.0.0.1", "::1", "[::1]", "db", "mailpit", "LOCALHOST"].every(isLocalHost)).toBe(true);
    expect(["127.0.0.2", "0.0.0.0", "localhost.", "api.resend.com", EXTERNAL, "db.example"].some(isLocalHost)).toBe(false);
  });
});

describe("guard over Node's real client paths (underlying connect replaced by a recorder: no I/O)", () => {
  it("net.createConnection / net.connect with a non-local host: refused before the transport (Root probe case)", async () => {
    const seen = recordOnly();
    await refused(() => net.createConnection({ host: EXTERNAL, port: 443 }), seen);
    await refused(() => net.connect({ host: EXTERNAL, port: 443 }), seen);
    await refused(() => net.connect(443, EXTERNAL), seen);
    await refused(() => new net.Socket().connect({ host: EXTERNAL, port: 443 }), seen);
    await refused(() => new net.Socket().connect(443, EXTERNAL), seen);
  });

  it("tls.connect, https.request and http.request to a non-local host: refused before the transport", async () => {
    const seen = recordOnly();
    await refused(() => tls.connect({ host: EXTERNAL, port: 443, servername: EXTERNAL }), seen);
    await refused(() => tls.connect(443, EXTERNAL), seen);
    await refused(() => https.request(`https://${EXTERNAL}/emails`, { method: "POST", agent: new https.Agent() }), seen);
    await refused(() => http.request(`http://${EXTERNAL}/`, { agent: new http.Agent() }), seen);
  });

  it("local PostgreSQL / SMTP / Unix-socket connections still reach the transport (normalized arrays included)", () => {
    const seen = recordOnly();
    opened.push(net.createConnection({ host: "127.0.0.1", port: 5432 }));
    opened.push(net.connect({ host: "db", port: 5432 }));
    opened.push(net.connect({ host: "mailpit", port: 1025 }));
    opened.push(new net.Socket().connect(1025, "localhost"));
    opened.push(net.connect({ path: "/tmp/.s.PGSQL.5432" }));
    expect(seen.map((s) => s.target)).toEqual([
      { kind: "tcp", host: "127.0.0.1" },
      { kind: "tcp", host: "db" },
      { kind: "tcp", host: "mailpit" },
      { kind: "tcp", host: "localhost" },
      { kind: "path" },
    ]);
    // Node's wrappers really pass ONE normalized array (what bypassed the first guard).
    expect(seen[0]!.shape).toEqual(["array"]);
    expect(seen[3]!.shape).toEqual(["number", "string"]);
  });

  it("a redirect from a local server to a non-local host: fetch rejects; only the local connection reached the transport", async () => {
    const real = underlyingConnect();
    const targets: ReturnType<typeof connectTarget>[] = [];
    restore = swapUnderlyingConnectForTests(function (this: net.Socket, ...args: unknown[]) {
      const t = connectTarget(args);
      targets.push(t);
      // Defence in depth inside the test itself: only ever forward a LOCAL connection.
      if (!(t.kind === "tcp" && isLocalHost(t.host))) throw new Error("test recorder: non-local connection reached the transport");
      return real.apply(this, args);
    });
    const server = http.createServer((_req, res) => res.writeHead(302, { location: `http://${EXTERNAL}/emails` }).end());
    await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
    const before = externalAttempts();
    try {
      const { port } = server.address() as net.AddressInfo;
      await expect(fetch(`http://127.0.0.1:${port}/start`)).rejects.toThrow();
      expect(externalAttempts()).toBeGreaterThan(before);
      expect(targets.length).toBeGreaterThanOrEqual(1);
      expect(targets.every((t) => t.kind === "tcp" && isLocalHost(t.host))).toBe(true);
    } finally {
      await new Promise<void>((r) => server.close(() => r()));
    }
  });

  it("positive local paths really connect: loopback TCP (normalized net.createConnection and direct Socket#connect) and a Unix socket echo through the REAL transport", async () => {
    const dir = await mkdtemp(path.join(os.tmpdir(), "teka-guard-"));
    const sock = path.join(dir, "echo.sock");
    const echo = () => net.createServer((s) => s.on("data", (d) => s.end(d)));
    const tcp = echo();
    const unix = echo();
    await new Promise<void>((r) => tcp.listen(0, "127.0.0.1", r));
    await new Promise<void>((r) => unix.listen(sock, r));
    const roundTrip = (s: net.Socket) =>
      new Promise<string>((resolve, reject) => {
        let got = "";
        s.on("data", (d) => (got += String(d)));
        s.on("end", () => resolve(got));
        s.on("error", reject);
        s.write("ping");
      });
    const before = externalAttempts();
    try {
      const { port } = tcp.address() as net.AddressInfo;
      expect(await roundTrip(net.createConnection({ host: "127.0.0.1", port }))).toBe("ping");
      expect(await roundTrip(new net.Socket().connect(port, "localhost"))).toBe("ping");
      expect(await roundTrip(net.createConnection({ path: sock }))).toBe("ping");
      expect(externalAttempts()).toBe(before);
    } finally {
      await new Promise<void>((r) => tcp.close(() => r()));
      await new Promise<void>((r) => unix.close(() => r()));
      await rm(dir, { recursive: true, force: true });
    }
  });

  it("fetch to a non-local URL is refused before any connection", async () => {
    const seen = recordOnly();
    const before = externalAttempts();
    await expect(fetch(`https://${EXTERNAL}/emails`, { method: "POST" })).rejects.toThrow("external network refused by the test guard");
    expect(externalAttempts()).toBe(before + 1);
    expect(seen).toEqual([]);
  });
});

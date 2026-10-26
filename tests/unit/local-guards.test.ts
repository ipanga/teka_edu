import pg from "pg";
import { describe, expect, it } from "vitest";
import {
  assertAppOrigin,
  assertDisposableDatabaseName,
  assertLocalAdminUrl,
  assertLocalDatabaseUrl,
  assertLocalSmtp,
  LOCAL_DB_HOSTS,
  LocalGuardError,
} from "@/server/config/local-guards";

describe("local-only guards", () => {
  it("accepts local Teka databases", () => {
    expect(() => assertLocalDatabaseUrl("postgres://teka_app:x@db:5432/teka_dev")).not.toThrow();
    expect(() => assertLocalDatabaseUrl("postgres://teka_app:x@127.0.0.1:5433/teka_test_abc123")).not.toThrow();
    expect(() => assertLocalDatabaseUrl("postgresql://teka_app:x@localhost:5432/teka_e2e_abcdef")).not.toThrow();
  });

  it.each([
    ["postgres://teka_app:x@51.222.220.79:5432/teka_dev"],
    ["postgres://teka_app:x@db.example.org:5432/teka_dev"],
    ["postgres://teka_app:x@db:5432/teka_prod"],
    ["postgres://teka_app:x@db:5432/postgres"],
    ["postgres://teka_app:x@db:5432/teka_dev?sslmode=require"],
    ["mysql://teka_app:x@db:5432/teka_dev"],
  ])("rejects %s", (url) => {
    expect(() => assertLocalDatabaseUrl(url)).toThrow();
  });

  // pg honours query parameters over the URL authority/path. Each case below has a
  // local-looking hostname but would make the driver reach another host, port, role,
  // database or server option. The guard must refuse all of them before any connection.
  const overrides = [
    "host=192.0.2.55",
    "host=%2Ftmp%2Fother",
    "port=6543",
    "user=postgres",
    "database=teka_prod",
    "dbname=teka_prod",
    "options=-c%20search_path%3Devil",
    "sslmode=require",
    "application_name=x",
  ];

  it.each(overrides)("rejects a runtime URL with ?%s", (query) => {
    expect(() => assertLocalDatabaseUrl(`postgres://teka_app:x@localhost/teka_dev?${query}`)).toThrow(LocalGuardError);
  });

  it.each(overrides)("rejects an admin URL with ?%s", (query) => {
    expect(() => assertLocalAdminUrl(`postgres://teka_admin:x@localhost/postgres?${query}`)).toThrow(LocalGuardError);
  });

  it.each([
    "postgres://teka_app:x@localhost/teka_dev?",
    "postgres://teka_app:x@localhost/teka_dev#host=192.0.2.55",
    "postgres://teka_app:x@localhost/teka_dev?host=192.0.2.55#frag",
    "postgres://teka_app:x@localhost/teka%5Fdev",
    "postgres://teka_app:x@localhost/teka_dev/extra",
    "postgres://teka_app:x@localhost:0/teka_dev",
    "postgres://teka app:x@localhost/teka_dev",
    "postgres://teka_app:x@%2Ftmp/teka_dev",
    "socket://teka_app:x@localhost/teka_dev",
    "/var/run/postgresql teka_dev",
  ])("rejects malformed or ambiguous runtime URL %s", (url) => {
    expect(() => assertLocalDatabaseUrl(url)).toThrow(LocalGuardError);
  });

  it.each([
    "mysql://teka_admin:x@localhost/postgres",
    "http://teka_admin:x@localhost/postgres",
    "socket://teka_admin:x@localhost/postgres",
  ])("requires the postgres protocol for the admin URL (%s)", (url) => {
    expect(() => assertLocalAdminUrl(url)).toThrow(LocalGuardError);
  });

  it("the driver's effective destination equals the guarded destination for every accepted URL", () => {
    const accepted: Array<[string, (u: string) => unknown]> = [
      ["postgres://teka_app:x@db:5432/teka_dev", assertLocalDatabaseUrl],
      ["postgres://teka_app:x@127.0.0.1:5433/teka_test_abc123", assertLocalDatabaseUrl],
      ["postgresql://teka_app:x@localhost/teka_e2e_abcdef", assertLocalDatabaseUrl],
      ["postgres://teka_migrator:ci-123-1-ephemeral@localhost:5432/teka_ci", assertLocalDatabaseUrl],
      ["postgres://teka_app:x@[::1]:5433/teka_dev", assertLocalDatabaseUrl],
      ["postgres://teka_admin:Ab-c_D9@db:5432/postgres", assertLocalAdminUrl],
      ["postgres://teka_admin:ci-123-1-ephemeral@localhost:5432/postgres", assertLocalAdminUrl],
    ];
    for (const [url, guard] of accepted) {
      const guarded = guard(url) as { host: string; port: string; database: string; user: string };
      // Constructing a client only parses the configuration; connect() is never called.
      const p = (new pg.Client({ connectionString: url }) as unknown as { connectionParameters: Record<string, unknown> })
        .connectionParameters;
      expect(LOCAL_DB_HOSTS.has(String(p.host)) || LOCAL_DB_HOSTS.has(`[${String(p.host)}]`)).toBe(true);
      expect(String(p.host).replace(/^(.*:.*)$/, "[$1]")).toBe(guarded.host);
      expect(String(p.port)).toBe(guarded.port);
      expect(p.database).toBe(guarded.database);
      expect(p.user).toBe(guarded.user);
      expect(p.options).toBeUndefined();
    }
  });

  it("documents the bypass the guard closes: pg itself follows ?host= (no connection made)", () => {
    const p = (new pg.Client({ connectionString: "postgres://u:x@localhost/teka_dev?host=192.0.2.55" }) as unknown as {
      connectionParameters: { host: string };
    }).connectionParameters;
    expect(p.host).toBe("192.0.2.55");
    expect(() => assertLocalDatabaseUrl("postgres://u:x@localhost/teka_dev?host=192.0.2.55")).toThrow(LocalGuardError);
  });

  it("restricts destructive routines to disposable test databases", () => {
    expect(() => assertDisposableDatabaseName("teka_test_abc123")).not.toThrow();
    expect(() => assertDisposableDatabaseName("teka_e2e_abc123")).not.toThrow();
    for (const name of ["teka_dev", "teka_ci", "postgres", "teka_test_", "teka_test_ab", "prod_teka_test_abc123"]) {
      expect(() => assertDisposableDatabaseName(name)).toThrow();
    }
  });

  it("requires the local maintenance database for admin tooling", () => {
    expect(() => assertLocalAdminUrl("postgres://teka_admin:x@db:5432/postgres")).not.toThrow();
    expect(() => assertLocalAdminUrl("postgres://teka_admin:x@remote.example:5432/postgres")).toThrow();
    expect(() => assertLocalAdminUrl("postgres://teka_admin:x@db:5432/teka_dev")).toThrow();
  });

  it("allows only the local test inbox for SMTP", () => {
    expect(() => assertLocalSmtp("mailpit", 1025)).not.toThrow();
    expect(() => assertLocalSmtp("smtp.gmail.com", 587)).toThrow();
    expect(() => assertLocalSmtp("mailpit", 0)).toThrow();
  });

  it("accepts only an exact loopback origin in Phase 3A", () => {
    expect(assertAppOrigin("http://localhost:3000", "local").origin).toBe("http://localhost:3000");
    for (const bad of ["http://edu.tootiye.com", "https://edu.tootiye.com", "http://localhost:3000/app", "http://*.localhost:3000", "http://user:pw@localhost:3000"]) {
      expect(() => assertAppOrigin(bad, "local")).toThrow();
    }
  });
});

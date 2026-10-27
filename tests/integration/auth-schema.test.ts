/**
 * The hand-written Drizzle tables must match the schema the PINNED Better Auth 1.7.13
 * expects for this exact configuration (getAuthTables of the configured options).
 */
import { getAuthTables } from "better-auth/db";
import { getTableColumns, getTableName } from "drizzle-orm";
import type { PgTable } from "drizzle-orm/pg-core";
import pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { betterAuthSchema } from "@/server/db/schema";
import { createHarness } from "./helpers/auth-harness";
import { createTestDb, type TestDb } from "./helpers/test-db";

let t: TestDb;
beforeAll(async () => {
  t = await createTestDb("schema");
});
afterAll(async () => t?.drop());

describe("Better Auth schema conformance", () => {
  it("every library field exists with the expected nullability; no unexpected issuer column", () => {
    const h = createHarness(t);
    const tables = getAuthTables(h.auth.options);
    // Phase 3B.3: the pinned two-factor plugin is registered (schema and format only).
    expect(Object.keys(tables).sort()).toEqual(["account", "rateLimit", "session", "twoFactor", "user", "verification"]);
    expect(Object.keys(tables.twoFactor!.fields).sort()).toEqual(["backupCodes", "failedVerificationCount", "lockedUntil", "secret", "userId", "verified"]);
    expect(Object.keys(tables.user!.fields)).toContain("twoFactorEnabled");
    // Teka is STRICTER than the plugin: verified NOT NULL without default (a row inserted
    // without it is refused) and only verified factors (CHECK), one per adult (UNIQUE).
    expect(getTableColumns(betterAuthSchema.twoFactor).verified.notNull).toBe(true);
    expect(getTableColumns(betterAuthSchema.twoFactor).verified.hasDefault).toBe(false);
    // Session assurance columns: declared to the library without defaultValue, NOT NULL.
    for (const k of ["tekaAssurance", "tekaLifetime", "tekaAuthenticatedAt", "tekaLastActivityAt", "tekaCredentialVersion", "tekaProofSecurityEpoch"]) {
      expect(tables.session!.fields[k]?.defaultValue, k).toBeUndefined();
      expect(tables.session!.fields[k]?.input, k).toBe(false);
      expect(tables.session!.fields[k]?.returned, k).toBe(false);
    }
    for (const [model, def] of Object.entries(tables)) {
      const table = (betterAuthSchema as Record<string, PgTable>)[model];
      expect(table, model).toBeDefined();
      const columns: Record<string, { notNull: boolean } | undefined> = getTableColumns(table!);
      expect(columns.id, `${model}.id`).toBeDefined();
      for (const [key, field] of Object.entries(def.fields)) {
        const name = field.fieldName ?? key;
        const col = columns[name];
        expect(col, `${model}.${name}`).toBeDefined();
        if (field.required && field.defaultValue === undefined && name !== "status" && name !== "registrationOrigin") {
          expect(col!.notNull, `${model}.${name} NOT NULL`).toBe(true);
        }
      }
      // The pinned account schema has no "issuer" field (OAuth-only concept, not enabled).
      expect(Object.keys(def.fields)).not.toContain("issuer");
    }
    expect(getTableName(betterAuthSchema.user)).toBe("auth_user");
  });

  it("the live database columns match the Drizzle definitions", async () => {
    const c = new pg.Client({ connectionString: t.migratorUrl });
    await c.connect();
    try {
      for (const table of Object.values(betterAuthSchema) as PgTable[]) {
        const live = await c.query<{ column_name: string; is_nullable: string }>(
          "select column_name, is_nullable from information_schema.columns where table_schema = 'public' and table_name = $1",
          [getTableName(table)],
        );
        const cols: { name: string; notNull: boolean }[] = Object.values(getTableColumns(table));
        const expected = cols.map((col) => [col.name, col.notNull ? "NO" : "YES"]);
        expect(live.rows.map((r) => [r.column_name, r.is_nullable]).sort()).toEqual(expected.sort());
      }
    } finally {
      await c.end();
    }
  });
});

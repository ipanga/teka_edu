import { defineConfig } from "drizzle-kit";

// Used only to *generate* SQL from the schema (`npm run db:generate`). Migrations are
// reviewed SQL files applied by scripts/db/migrate.ts as the migrator role; drizzle-kit
// never connects to a database in this project.
export default defineConfig({
  dialect: "postgresql",
  schema: "./src/server/db/schema/index.ts",
  out: "./src/server/db/migrations",
  strict: true,
  verbose: true,
});

/**
 * Local D1 for tests: a Miniflare instance with an in-memory D1 database and
 * the real migrations applied. Never touches a hosted database.
 */
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import type { D1Like } from "./d1-store";

const MIGRATIONS_DIR = fileURLToPath(new URL("../../../../migrations", import.meta.url));

/** The statements of every migration file, in order. Comments are stripped, statements split on `;`. */
export function migrationStatements(dir = MIGRATIONS_DIR): string[] {
  return readdirSync(dir)
    .filter((f) => f.endsWith(".sql"))
    .sort()
    .flatMap((f) =>
      readFileSync(join(dir, f), "utf8")
        .replace(/--[^\n]*/g, "")
        .split(";")
        .map((s) => s.replace(/\s+/g, " ").trim())
        .filter(Boolean),
    );
}

export type TestD1 = {
  db: D1Like;
  /** Empty every table (keeps the schema). */
  reset(): Promise<void>;
  dispose(): Promise<void>;
};

const TABLES_CHILD_FIRST = ["week_snapshots", "item_events", "items", "key_results", "objectives", "kpis", "weeks", "settings"];

/**
 * A local D1 from wrangler's `getPlatformProxy` (Miniflare under the hood):
 * in-memory only (`persist: false`), no remote bindings, no `.env` files read.
 */
export async function createTestD1(): Promise<TestD1> {
  const { getPlatformProxy } = await import("wrangler");
  const proxy = await getPlatformProxy<{ PLANNER_DB: D1Like }>({
    configPath: fileURLToPath(new URL("../../wrangler.test.jsonc", import.meta.url)),
    persist: false,
    remoteBindings: false,
    envFiles: [],
  });
  const db = proxy.env.PLANNER_DB;
  for (const stmt of migrationStatements()) await db.prepare(stmt).all();
  return {
    db,
    async reset() {
      await db.batch(TABLES_CHILD_FIRST.map((t) => db.prepare(`DELETE FROM ${t}`)));
    },
    dispose: () => proxy.dispose(),
  };
}

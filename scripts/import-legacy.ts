/**
 * P7: one-off import of the old JSON file store and the Notion to-do list into D1. NICK RUNS THIS.
 * Nothing here is run by the unattended runner, and nothing is applied unless you pass --apply.
 *
 *   pnpm import:legacy --legacy .data/planner.json --notion ~/Downloads/todo.csv            (dry run)
 *   pnpm import:legacy --legacy .data/planner.json --notion todo.csv --apply --local         (rehearse on local D1)
 *   pnpm import:legacy --legacy .data/planner.json --notion todo.csv --apply --remote        (the real one; asks y/N)
 *
 *   add --week 2026-11-29 to put open Notion items due by that week's Saturday onto that week (as C).
 *
 * Either source may be left out. The default mode is --dry-run: it prints every row it would insert and
 * writes nothing (it does not even contact Cloudflare). Re-running --apply inserts nothing new:
 * every row has an id derived from its source and is written with INSERT OR IGNORE.
 * Migration 0002 (and anything after) must already be applied; the script checks before writing.
 */
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { createInterface } from "node:readline/promises";
import { addDays, isIsoDate, sundayOf } from "../packages/domain/src/dates";
import { buildImport, countByTable, formatDryRun } from "../packages/domain/src/import/run";
import { statementsToSql } from "../packages/domain/src/import/sql";

const USAGE = "Usage: pnpm import:legacy [--legacy <planner.json>] [--notion <export.csv>] [--week <sunday>] [--dry-run | --apply (--local | --remote)] [--db planner]";

function parseArgs(argv: string[]) {
  const a = { legacy: undefined as string | undefined, notion: undefined as string | undefined, week: undefined as string | undefined, apply: false, local: false, remote: false, db: "planner" };
  for (let i = 0; i < argv.length; i++) {
    const k = argv[i];
    if (k === "--legacy") a.legacy = argv[++i];
    else if (k === "--notion") a.notion = argv[++i];
    else if (k === "--week") a.week = argv[++i];
    else if (k === "--db") a.db = argv[++i] ?? "planner";
    else if (k === "--apply") a.apply = true;
    else if (k === "--dry-run") a.apply = false;
    else if (k === "--local") a.local = true;
    else if (k === "--remote") a.remote = true;
    else if (k === "--") continue;
    else throw new Error(`Unknown argument ${k}. ${USAGE}`);
  }
  if (!a.legacy && !a.notion) throw new Error(`Give at least one of --legacy or --notion. ${USAGE}`);
  if (a.week !== undefined && !(isIsoDate(a.week) && sundayOf(a.week) === a.week)) throw new Error(`--week takes a Sunday (YYYY-MM-DD), got ${a.week}. ${USAGE}`);
  if (a.apply && a.local === a.remote) throw new Error(`--apply needs exactly one of --local or --remote. ${USAGE}`);
  if (!a.apply && (a.local || a.remote)) throw new Error(`--local/--remote only go with --apply (the dry run never contacts a database). ${USAGE}`);
  return a;
}

const WEB = resolve(import.meta.dirname, "../apps/web");

function wrangler(db: string, target: "--local" | "--remote", args: string[]): string {
  const r = spawnSync("pnpm", ["exec", "wrangler", "d1", "execute", db, target, ...args], { cwd: WEB, encoding: "utf8" });
  if (r.status !== 0) throw new Error(`wrangler failed:\n${r.stdout}\n${r.stderr}`);
  return r.stdout;
}

function query<T>(db: string, target: "--local" | "--remote", sql: string): T[] {
  const out = wrangler(db, target, ["--json", `--command=${sql}`]);
  const json = JSON.parse(out.slice(out.indexOf("["))) as { results: T[] }[];
  return json[0]?.results ?? [];
}

const counts = (db: string, t: "--local" | "--remote") =>
  query<{ w: number; i: number; e: number }>(db, t, "SELECT (SELECT COUNT(*) FROM weeks) AS w, (SELECT COUNT(*) FROM items) AS i, (SELECT COUNT(*) FROM item_events) AS e")[0]!;

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const now = new Date().toISOString();
  const read = (p: string) => readFileSync(resolve(p), "utf8");
  const { plan, statements } = buildImport(
    {
      legacyJson: args.legacy ? (JSON.parse(read(args.legacy)) as unknown) : undefined,
      notionCsv: args.notion ? read(args.notion) : undefined,
      notionOptions: args.week ? { week: { start_date: args.week, end_date: addDays(args.week, 6) } } : undefined,
    },
    now,
  );

  console.log(formatDryRun(plan, statements));
  if (!args.apply) {
    console.log("\nDry run only. Add --apply --local to rehearse on local D1, or --apply --remote for the real database.");
    return;
  }

  const target = args.remote ? "--remote" : "--local";
  const cols = query<{ name: string }>(args.db, target, "SELECT name FROM pragma_table_info('items')").map((r) => r.name);
  const missing = ["lane", "rank", "category"].filter((c) => !cols.includes(c));
  if (missing.length > 0) {
    throw new Error(`The ${target.slice(2)} '${args.db}' database is missing items.${missing.join(", items.")}. Apply migration 0002 first (scripts/apply-migrations.sh). Nothing was written.`);
  }

  if (args.remote) {
    const rl = createInterface({ input: process.stdin, output: process.stdout });
    const yn = await rl.question(`\nWrite these rows to the REMOTE '${args.db}' database now? [y/N] `);
    rl.close();
    if (yn.trim() !== "y") {
      console.log("Not applied.");
      return;
    }
  }

  const before = counts(args.db, target);
  const file = join(mkdtempSync(join(tmpdir(), "import-legacy-")), "import.sql");
  writeFileSync(file, statementsToSql(statements));
  wrangler(args.db, target, [`--file=${file}`]);
  const after = counts(args.db, target);
  const planned = countByTable(statements);
  console.log(
    `\nApplied to ${target.slice(2)} '${args.db}'.\n` +
      `  weeks:       ${after.w - before.w} inserted (of ${planned.weeks} planned)\n` +
      `  items:       ${after.i - before.i} inserted (of ${planned.items} planned)\n` +
      `  item_events: ${after.e - before.e} inserted (of ${planned.item_events} planned)\n` +
      "Run the same command again: every line should say 0 inserted.",
  );
}

main().catch((e: unknown) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});

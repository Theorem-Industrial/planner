/** P7 glue the script and the tests share: build the plan from the sources, and format the dry run. */
import { mapLegacyFile } from "./legacy";
import { mapNotionCsv, type NotionOptions } from "./notion";
import { mergePlans, type ImportPlan } from "./plan";
import { planToStatements, type ImportStatement } from "./sql";

export type ImportSources = { legacyJson?: unknown; notionCsv?: string; notionOptions?: NotionOptions };

export function buildImport(sources: ImportSources, now: string): { plan: ImportPlan; statements: ImportStatement[] } {
  const plans: ImportPlan[] = [];
  if (sources.legacyJson !== undefined) plans.push(mapLegacyFile(sources.legacyJson, now));
  if (sources.notionCsv !== undefined) plans.push(mapNotionCsv(sources.notionCsv, now, sources.notionOptions));
  const plan = mergePlans(...plans);
  return { plan, statements: planToStatements(plan, now) };
}

export function countByTable(statements: ImportStatement[]): Record<ImportStatement["table"], number> {
  const c = { weeks: 0, items: 0, item_events: 0 };
  for (const s of statements) c[s.table]++;
  return c;
}

/** What `--dry-run` prints: every row it would insert, per table, then counts and warnings. */
export function formatDryRun(plan: ImportPlan, statements: ImportStatement[]): string {
  const lines: string[] = ["DRY RUN: nothing is written.", ""];
  for (const table of ["weeks", "items", "item_events"] as const) {
    const rows = statements.filter((s) => s.table === table);
    lines.push(`${table} (${rows.length})`);
    for (const r of rows) lines.push(`  + ${r.label}`);
    lines.push("");
  }
  const c = countByTable(statements);
  lines.push(`Would insert up to: ${c.weeks} weeks, ${c.items} items, ${c.item_events} item events.`);
  lines.push("Rows whose id (or week start date) already exists in the database are skipped at apply time, so a second run inserts nothing.");
  if (plan.warnings.length > 0) {
    lines.push("", `Warnings (${plan.warnings.length}):`);
    for (const w of plan.warnings) lines.push(`  ! ${w}`);
  }
  return lines.join("\n");
}

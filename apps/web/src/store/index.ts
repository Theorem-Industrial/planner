import { getCloudflareContext } from "@opennextjs/cloudflare";
import { isoDate } from "@planner/domain/dates";
import { createMemoryStore } from "@planner/domain/store/memory-store";
import type { PlannerStore } from "@planner/domain/store/planner-store";
import { createD1Store, type D1Like } from "./d1-store";
import { createFileStore } from "./file-store";

/** The `PLANNER_DB` D1 binding when running on Workers (or `next dev` with the Cloudflare dev context), else undefined. */
function d1Binding(): D1Like | undefined {
  try {
    return (getCloudflareContext().env as { PLANNER_DB?: D1Like }).PLANNER_DB;
  } catch {
    return undefined; // not on Workers: there is no Cloudflare context
  }
}

let cached: { kind: string; file: string | undefined; store: PlannerStore } | undefined;

/**
 * Picks the store from `PLANNER_STORE=memory|file|d1`. Unset, it is D1 when the
 * Worker has the `PLANNER_DB` binding and the local file store otherwise.
 * D1 stores are cheap wrappers over the binding and are made per call.
 */
export function getStore(): PlannerStore {
  const kind = process.env.PLANNER_STORE?.trim() || (d1Binding() ? "d1" : "file");
  if (kind === "d1") {
    const db = d1Binding();
    if (!db) {
      throw new Error('PLANNER_STORE=d1 but the Worker has no "PLANNER_DB" D1 binding (see apps/web/wrangler.jsonc)');
    }
    return createD1Store(db);
  }
  const file = process.env.PLANNER_DATA_FILE;
  if (cached && cached.kind === kind && cached.file === file) return cached.store;
  let store: PlannerStore;
  if (kind === "memory") store = createMemoryStore();
  else if (kind === "file") store = createFileStore();
  else throw new Error(`Unknown PLANNER_STORE "${kind}"; expected "memory", "file" or "d1"`);
  cached = { kind, file, store };
  return store;
}

/**
 * The store for a page load: first writes any snapshots that are due (weeks that
 * ended by the calendar and have none yet). Idempotent, and on most loads a single
 * cheap query that finds nothing (DIRECTIVES §4: "on any app load").
 */
export async function openStore(): Promise<PlannerStore> {
  const store = getStore();
  await store.snapshotEndedWeeks(isoDate());
  return store;
}

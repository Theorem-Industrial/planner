import { createFileStore } from "./file-store";
import { createMemoryStore } from "@planner/domain/store/memory-store";
import type { PlannerStore } from "@planner/domain/store/planner-store";

let cached: { kind: string; file: string | undefined; store: PlannerStore } | undefined;

/** Picks the store from `PLANNER_STORE=memory|file` (default `file`). */
export function getStore(): PlannerStore {
  const kind = process.env.PLANNER_STORE?.trim() || "file";
  const file = process.env.PLANNER_DATA_FILE;
  if (cached && cached.kind === kind && cached.file === file) return cached.store;
  let store: PlannerStore;
  if (kind === "memory") store = createMemoryStore();
  else if (kind === "file") store = createFileStore();
  else throw new Error(`Unknown PLANNER_STORE "${kind}"; expected "memory" or "file"`);
  cached = { kind, file, store };
  return store;
}

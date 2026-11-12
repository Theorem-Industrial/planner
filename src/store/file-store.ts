/**
 * File-backed `PlannerStore` for local dev (ARCHITECTURE §4). Wraps the memory
 * store, which owns all behaviour. Before each call the file is re-read
 * (validated with zod); after a call that changed state it's rewritten
 * atomically (temp file, then rename). Calls are serialised, so concurrent
 * writes in one process can't interleave.
 *
 * A corrupt or unsupported file throws `StoreFileError`; it's never replaced
 * with an empty store.
 */
import { mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { z } from "zod";
import {
  connectionSchema,
  dayPlanSchema,
  itemEventSchema,
  itemSchema,
  slotAssignmentSchema,
  weekSchema,
} from "../domain/types";
import { createMemoryStore, type MemorySnapshot, type MemoryStoreOptions } from "./memory-store";
import type { PlannerStore } from "./planner-store";

export const FILE_SCHEMA_VERSION = 1;
export const DEFAULT_DATA_FILE = ".data/planner.json";

export class StoreFileError extends Error {
  constructor(
    readonly file: string,
    message: string,
  ) {
    super(`Planner data file ${file} is unusable: ${message}. It was left untouched; fix or move it.`);
    this.name = "StoreFileError";
  }
}

const fileSchema = z.object({
  version: z.number().int(),
  counter: z.number().int().nonnegative(),
  items: z.array(itemSchema),
  connections: z.array(connectionSchema),
  weeks: z.array(weekSchema),
  assignments: z.array(slotAssignmentSchema),
  events: z.array(itemEventSchema),
  plans: z.array(dayPlanSchema),
});

export type FileStoreOptions = MemoryStoreOptions & {
  /** Defaults to `PLANNER_DATA_FILE`, then `.data/planner.json`. */
  file?: string;
};

const EMPTY: MemorySnapshot = {
  items: [],
  connections: [],
  weeks: [],
  assignments: [],
  events: [],
  plans: [],
  counter: 0,
};

function load(file: string): MemorySnapshot | null {
  let raw: string;
  try {
    raw = readFileSync(file, "utf8");
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw e;
  }
  let json: unknown;
  try {
    json = JSON.parse(raw);
  } catch (e) {
    throw new StoreFileError(file, `not valid JSON (${(e as Error).message})`);
  }
  const version = (json as { version?: unknown } | null)?.version;
  if (version !== FILE_SCHEMA_VERSION) {
    throw new StoreFileError(
      file,
      `schema version ${JSON.stringify(version)} is not supported (expected ${FILE_SCHEMA_VERSION})`,
    );
  }
  const parsed = fileSchema.safeParse(json);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    throw new StoreFileError(file, `invalid data at ${issue?.path.join(".") || "(root)"}: ${issue?.message}`);
  }
  const { version: _version, ...snap } = parsed.data;
  void _version;
  return snap;
}

function save(file: string, snap: MemorySnapshot): void {
  const dir = dirname(file);
  mkdirSync(dir, { recursive: true });
  const tmp = join(dir, `.${process.pid}-${Date.now()}-${Math.random().toString(36).slice(2)}.tmp`);
  try {
    writeFileSync(tmp, JSON.stringify({ version: FILE_SCHEMA_VERSION, ...snap }, null, 2) + "\n");
    renameSync(tmp, file);
  } catch (e) {
    rmSync(tmp, { force: true });
    throw e;
  }
}

export function createFileStore(options: FileStoreOptions = {}): PlannerStore {
  const file = options.file ?? process.env.PLANNER_DATA_FILE ?? DEFAULT_DATA_FILE;
  const inner = createMemoryStore(options);
  let queue: Promise<unknown> = Promise.resolve();

  const run = async (fn: () => Promise<unknown>): Promise<unknown> => {
    inner.restore(load(file) ?? EMPTY);
    const before = JSON.stringify(inner.snapshot());
    const result = await fn();
    const after = inner.snapshot();
    if (JSON.stringify(after) !== before) save(file, after);
    return result;
  };

  return new Proxy(inner, {
    get(target, prop) {
      const member = Reflect.get(target, prop, target) as unknown;
      if (typeof member !== "function" || prop === "snapshot" || prop === "restore") return member;
      return (...args: unknown[]) => {
        const call = () => run(() => (member as (...a: unknown[]) => Promise<unknown>).apply(target, args));
        const next = queue.then(call);
        queue = next.catch(() => undefined);
        return next;
      };
    },
  }) as PlannerStore;
}

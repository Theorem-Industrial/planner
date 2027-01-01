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
import { normalizeLayout, summaryLayoutSchema } from "@planner/domain/summary-layout";
import { categoryListSchema } from "@planner/domain/categories";
import { deriveCode, placement } from "@planner/domain/lanes";
import {
  itemEventSchema,
  itemSchema,
  keyResultSchema,
  kpiSchema,
  objectiveSchema,
  slotSchema,
  weekSchema,
  weekSnapshotSchema,
  type Item,
} from "@planner/domain/types";
import { createMemoryStore, type MemorySnapshot, type MemoryStoreOptions } from "@planner/domain/store/memory-store";
import type { PlannerStore } from "@planner/domain/store/planner-store";

/**
 * 2: items carry week_id/code/carried_from/carried_weeks and due_date; assignments are derived, not stored.
 * 3: no day plans, no board check.
 * 4: items store `lane` and `rank`; the slot label (`code`) is derived and no longer written; subcategories.
 *    Later additions read with defaults: item `stage`/`delegated_to` (P4c), objectives, key results, snapshots (P5/P6).
 * Version 3 files are still read: their `code` becomes lane and rank.
 */
export const FILE_SCHEMA_VERSION = 4;
const READABLE_VERSIONS: readonly number[] = [3, 4];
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

// On disk an item has no `code` (it is derived from lane and rank); a version 3 file still has one.
const fileItemSchema = z.preprocess(
  upgradeFocusLane,
  itemSchema.omit({ code: true }).extend({ code: slotSchema.nullable().optional() }),
);

/**
 * Before 2026-11-29 the focus grid was one lane `b_focus` ranked row-major (1–9). It is now three
 * lanes of three (b_focus1–3, one per focus area). Rank r sat in area (r-1)%3+1, row (r-1)/3+1.
 */
function upgradeFocusLane(raw: unknown): unknown {
  if (!raw || typeof raw !== "object") return raw;
  const row = raw as { lane?: unknown; rank?: unknown };
  if (row.lane !== "b_focus" || typeof row.rank !== "number") return raw;
  return { ...row, lane: `b_focus${((row.rank - 1) % 3) + 1}`, rank: Math.floor((row.rank - 1) / 3) + 1 };
}

const fileSchema = z.object({
  version: z.number().int(),
  counter: z.number().int().nonnegative(),
  items: z.array(fileItemSchema),
  weeks: z.array(weekSchema),
  events: z.array(itemEventSchema),
  categories: categoryListSchema.nullable().default(null),
  // Added with P5/P6; older version 4 files have none and read as empty.
  objectives: z.array(objectiveSchema).default([]),
  key_results: z.array(keyResultSchema).default([]),
  kpis: z.array(kpiSchema).default([]),
  snapshots: z.array(weekSnapshotSchema).default([]),
  summary_layout: summaryLayoutSchema.transform(normalizeLayout).nullable().default(null),
});

type FileItem = z.infer<typeof fileItemSchema>;

/** Rebuild the in-memory item: version 3 gives lane and rank from `code`; otherwise the label derives from them. */
function toItem(file: FileItem, version: number): Item {
  if (version === 3 && file.code) return { ...file, ...placement(file.code) };
  const { code: _code, ...rest } = file;
  void _code;
  return { ...rest, code: deriveCode(rest) };
}

export type FileStoreOptions = MemoryStoreOptions & {
  /** Defaults to `PLANNER_DATA_FILE`, then `.data/planner.json`. */
  file?: string;
};

const EMPTY: MemorySnapshot = {
  items: [],
  weeks: [],
  events: [],
  counter: 0,
  categories: null,
  objectives: [],
  key_results: [],
  kpis: [],
  snapshots: [],
  summary_layout: null,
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
  if (typeof version !== "number" || !READABLE_VERSIONS.includes(version)) {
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
  const { version: fileVersion, items, ...rest } = parsed.data;
  return { ...rest, items: items.map((i) => toItem(i, fileVersion)) };
}

function save(file: string, snap: MemorySnapshot): void {
  const dir = dirname(file);
  mkdirSync(dir, { recursive: true });
  const tmp = join(dir, `.${process.pid}-${Date.now()}-${Math.random().toString(36).slice(2)}.tmp`);
  try {
    // The slot label is derived from lane and rank, so it is not written.
    const items = snap.items.map(({ code: _code, ...item }) => {
      void _code;
      return item;
    });
    writeFileSync(tmp, JSON.stringify({ version: FILE_SCHEMA_VERSION, ...snap, items }, null, 2) + "\n");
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

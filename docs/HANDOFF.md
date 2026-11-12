# Handoff — T08 File store

## Done
- `src/store/file-store.ts`: `createFileStore({ file?, now?, newId? })`. Path defaults to `PLANNER_DATA_FILE`, then `.data/planner.json` (already git-ignored).
- Atomic writes (temp file in the same dir, then rename), `version: 1` field, zod validation on load. A corrupt file, bad JSON or unknown version throws `StoreFileError` and the file is left untouched (never replaced by an empty store).
- `src/store/index.ts`: `getStore()` picks `PLANNER_STORE=memory|file` (default `file`); unknown values throw. `supabase` isn't wired yet (database phase).
- Tests (`file-store.test.ts`): the full contract suite against the file store in a temp dir, reload-after-write, no leftover temp files, concurrent writes, three corrupt-file cases, `getStore`.
- Lint, typecheck and all tests (339) pass.

## Decisions
- The file store wraps `MemoryStore` (new `snapshot()`/`restore()`), so behaviour can't drift between stores. Each call re-reads the file, runs, and writes only if state changed. Calls are serialised in-process. Fine for one user; not safe across multiple processes writing at once.
- Whole file is rewritten per change; OK at this data size.
- `getStore()` caches the instance per (kind, file) so env changes in tests take effect.

## Stubbed
- Nothing.

## Found while working
- Item event ordering is kept by array order in the file, as the T07 note asked.
- Supabase store later needs to add `supabase` to `getStore()`.

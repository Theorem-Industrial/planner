-- Planner core schema (DIRECTIVES section 5). D1 / SQLite.
-- Every table has a stable text id and updated_at. No user tables, no day plans, no board check.
-- Applied with `wrangler d1 migrations apply planner` (see scripts/apply-migrations.sh).
-- Keep one statement per `;` and no `;` inside strings: tests split this file on semicolons.

CREATE TABLE weeks (
  id TEXT PRIMARY KEY NOT NULL,
  start_date TEXT NOT NULL UNIQUE,
  end_date TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'closed')),
  closed_at TEXT,
  -- Focus-area names for this week, a JSON array of {position, name}. They carry over to the next week.
  focus_areas TEXT NOT NULL DEFAULT '[]',
  updated_at TEXT NOT NULL
);

CREATE TABLE objectives (
  id TEXT PRIMARY KEY NOT NULL,
  level TEXT NOT NULL CHECK (level IN ('annual', 'quarterly')),
  parent_id TEXT REFERENCES objectives (id),
  period TEXT NOT NULL,
  title TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE key_results (
  id TEXT PRIMARY KEY NOT NULL,
  objective_id TEXT NOT NULL REFERENCES objectives (id),
  label TEXT NOT NULL,
  current REAL NOT NULL DEFAULT 0,
  target REAL NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE items (
  id TEXT PRIMARY KEY NOT NULL,
  -- The week this row belongs to; NULL for an item not yet planned into a week.
  week_id TEXT REFERENCES weeks (id),
  -- The slot (A1 to B14) held in the week; NULL is C. Priority follows the slot.
  code TEXT,
  title TEXT NOT NULL,
  sub TEXT NOT NULL DEFAULT '',
  notes TEXT NOT NULL DEFAULT '',
  org TEXT NOT NULL,
  priority TEXT NOT NULL CHECK (priority IN ('A', 'B', 'C')),
  due_date TEXT,
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'done', 'dropped')),
  move_count INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  completed_at TEXT,
  -- The previous week's row this one was carried over from. Not a foreign key: the old row may be deleted.
  carried_from TEXT,
  carried_weeks INTEGER NOT NULL DEFAULT 0,
  key_result_id TEXT REFERENCES key_results (id)
);

CREATE INDEX items_week_id ON items (week_id);

CREATE INDEX items_due_date ON items (due_date);

CREATE INDEX items_carried_from ON items (carried_from);

CREATE TABLE item_events (
  id TEXT PRIMARY KEY NOT NULL,
  item_id TEXT NOT NULL,
  kind TEXT NOT NULL,
  from_value TEXT,
  to_value TEXT,
  at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX item_events_item_id ON item_events (item_id);

CREATE TABLE week_snapshots (
  week_id TEXT PRIMARY KEY NOT NULL REFERENCES weeks (id),
  signal_pct REAL,
  -- JSON: {"A": {"done": n, "total": n}, "B": {...}, "C": {...}}
  counts TEXT NOT NULL,
  closed_at TEXT NOT NULL,
  corrected_at TEXT,
  updated_at TEXT NOT NULL
);

CREATE TABLE settings (
  key TEXT PRIMARY KEY NOT NULL,
  value TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

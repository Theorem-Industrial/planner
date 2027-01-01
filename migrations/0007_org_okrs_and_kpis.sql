-- Summary by org (Nick, 2027-01-01): every objective belongs to an org, a key result can carry
-- a short checklist, and KPIs are stored per org. Existing objectives become Truda's.
ALTER TABLE objectives ADD COLUMN org TEXT NOT NULL DEFAULT 'truda' CHECK (org IN ('truda', 'theorem', 'arena', 'personal'));
-- JSON array of {text, done}. Steps are reminders; they never change the score.
ALTER TABLE key_results ADD COLUMN steps TEXT NOT NULL DEFAULT '[]';
CREATE TABLE kpis (
  id TEXT PRIMARY KEY NOT NULL,
  org TEXT NOT NULL CHECK (org IN ('truda', 'theorem', 'arena', 'personal')),
  label TEXT NOT NULL,
  unit TEXT NOT NULL DEFAULT 'number' CHECK (unit IN ('number', 'usd', 'percent')),
  better TEXT NOT NULL DEFAULT 'higher' CHECK (better IN ('higher', 'lower')),
  -- NULL until there is a reading (current) or a goal (target).
  current REAL,
  target REAL,
  updated_at TEXT NOT NULL
);

-- Two more Weekly Focus statuses (Nick, 2026-11-29): behind and blocked.
-- SQLite can't change a CHECK in place, so the column is swapped: add the new one, copy, drop, rename.
ALTER TABLE items ADD COLUMN stage_next TEXT NOT NULL DEFAULT 'todo'
  CHECK (stage_next IN ('todo', 'scheduled', 'delegated', 'in_progress', 'behind', 'blocked'));
UPDATE items SET stage_next = stage;
ALTER TABLE items DROP COLUMN stage;
ALTER TABLE items RENAME COLUMN stage_next TO stage;

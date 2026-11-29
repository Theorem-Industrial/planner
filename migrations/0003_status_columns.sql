-- 0003: the status board (P4c). NOT applied remotely yet (scripts/apply-migrations.sh applies it).
--
-- `status` stays open / done / dropped: the weekly signal, carry-over and the P7 import all use it.
-- `stage` is where an OPEN item sits on the Weekly Focus board: todo, scheduled, delegated or
-- in_progress. A done item is in the Done column whatever its stage. Scheduled needs a due date and
-- Delegated needs `delegated_to` (enforced in packages/domain, items.ts setStage).
ALTER TABLE items ADD COLUMN stage TEXT NOT NULL DEFAULT 'todo' CHECK (stage IN ('todo', 'scheduled', 'delegated', 'in_progress'));

ALTER TABLE items ADD COLUMN delegated_to TEXT;

CREATE INDEX week_snapshots_closed_at ON week_snapshots (closed_at);

CREATE INDEX key_results_objective_id ON key_results (objective_id);

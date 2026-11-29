-- Measure What Matters: an objective is committed (expected to hit 1.0) or
-- aspirational (0.7 is a success). Existing objectives become committed.
ALTER TABLE objectives ADD COLUMN kind TEXT NOT NULL DEFAULT 'committed' CHECK (kind IN ('committed', 'aspirational'));

-- 0002: ranked lanes, subcategories. NOT applied remotely yet (scripts/apply-migrations.sh applies it).
--
-- Rank is the source of truth for order; the slot label (A1..A4, B1..B5, B6..B14) is DERIVED from
-- a row's lane and rank and is no longer stored. `lane` is one of a_pro (A1-A2), a_personal (A3-A4),
-- b_conn (B1-B5), b_focus (B6-B14, the 3 x 3 grid ranked row-major); `rank` is the position in the
-- lane, 1 = first. For a C row (lane NULL) `rank` is the manual order among the week's C rows.
ALTER TABLE items ADD COLUMN lane TEXT;

ALTER TABLE items ADD COLUMN rank INTEGER;

-- Subcategory id from the settings list `categories` (not the org). NULL = none.
ALTER TABLE items ADD COLUMN category TEXT;

-- Carry the existing labels over: each stored slot becomes a lane and a position in it.
UPDATE items SET lane = CASE WHEN code IN ('A1', 'A2') THEN 'a_pro' WHEN code IN ('A3', 'A4') THEN 'a_personal' WHEN code IN ('B1', 'B2', 'B3', 'B4', 'B5') THEN 'b_conn' ELSE 'b_focus' END, rank = CASE code WHEN 'A1' THEN 1 WHEN 'A2' THEN 2 WHEN 'A3' THEN 1 WHEN 'A4' THEN 2 WHEN 'B1' THEN 1 WHEN 'B2' THEN 2 WHEN 'B3' THEN 3 WHEN 'B4' THEN 4 WHEN 'B5' THEN 5 WHEN 'B6' THEN 1 WHEN 'B7' THEN 2 WHEN 'B8' THEN 3 WHEN 'B9' THEN 4 WHEN 'B10' THEN 5 WHEN 'B11' THEN 6 WHEN 'B12' THEN 7 WHEN 'B13' THEN 8 WHEN 'B14' THEN 9 END WHERE code IS NOT NULL;

ALTER TABLE items DROP COLUMN code;

CREATE INDEX items_category ON items (category);

-- The seeded subcategory list (user-editable in the app). A missing row also reads as this list.
INSERT OR IGNORE INTO settings (key, value, updated_at) VALUES ('categories', '[{"id":"fundraising","label":"Fundraising","retired":false},{"id":"executive","label":"Executive","retired":false},{"id":"finance","label":"Finance","retired":false},{"id":"sales","label":"Sales","retired":false},{"id":"product","label":"Product","retired":false},{"id":"family","label":"Family","retired":false},{"id":"self","label":"Self","retired":false}]', '2026-11-25T00:00:00.000Z');

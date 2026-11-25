-- Manual order among the C rows of a week (1 = top), set by dragging on the Weekly Focus board.
-- NULL means nobody has ordered the row; such rows sort after ranked ones, in creation order.
ALTER TABLE items ADD COLUMN rank INTEGER;

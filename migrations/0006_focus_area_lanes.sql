-- Each focus area is its own ranked list (Nick, 2026-11-29): moving a card in one area no longer
-- reshuffles the others. The one 3 × 3 lane `b_focus` (row-major B6 B7 B8 / B9 …) becomes three
-- lanes of three: b_focus1 = B6 B9 B12, b_focus2 = B7 B10 B13, b_focus3 = B8 B11 B14.
-- Same labels for every existing card: rank r in b_focus sat at column (r-1)%3+1, row (r-1)/3+1.
UPDATE items
SET lane = 'b_focus' || ((rank - 1) % 3 + 1),
    rank = (rank - 1) / 3 + 1
WHERE lane = 'b_focus' AND rank IS NOT NULL;

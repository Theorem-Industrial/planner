-- Hand-picked order for objectives, key results and KPIs (drag and drop on Summary).
-- NULL means never dragged: those rows come last, in creation order.
ALTER TABLE objectives ADD COLUMN sort INTEGER;
ALTER TABLE key_results ADD COLUMN sort INTEGER;
ALTER TABLE kpis ADD COLUMN sort INTEGER;

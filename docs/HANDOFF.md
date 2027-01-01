# Handoff

## 2027-01-01: Summary by org
- Summary uses the full width like Weekly Focus: one signal strip, then a column each for Truda, Arena and Personal (Theorem can be added). Period switch: the year or Q1 to Q4.
- Rows are one line. Click an objective, key result or KPI to edit it in place; "+" adds. Delete asks twice.
- New data (migration 0007): `org` on objectives (existing rows become Truda), `steps` on key results (a checklist that never changes the score), and a `kpis` table. KPIs and steps are in `/api/v1/okrs` and `/api/v1/export`.
- A score with no progress yet shows grey "Not started" instead of red.
- Decisions: KPI health is 90%+ of target green, 70%+ yellow; the target applies to whatever period Nick sets it for, and no history is kept.
- Not stored: KPI history by month (the Google Sheet has it).

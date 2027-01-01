# Handoff

## 2027-01-01: drag and drop on Summary
- Objectives, key results and KPIs can be dragged to reorder them or move them: objectives and KPIs between columns, key results between objectives. Same gestures as Weekly Focus: mouse, long-press on touch, or Space and arrows on the ⠿ handle.
- A move shows at once and goes back if it can't be saved. A moved key result keeps its progress, steps and linked items; a moved objective takes its key results along.
- New data (migration 0008): a `sort` column on `objectives`, `key_results` and `kpis`. Empty means never dragged, which sorts last in creation order.
- Rules are in `packages/domain/src/okr-order.ts`; where a drop can land is in `features/summary/drop-model.ts`.
- Not included: dragging an objective to another quarter or year, and dragging steps (reorder those as text lines in the key result's form).
- A quarterly objective moved to another column keeps its link to the annual objective it supports.

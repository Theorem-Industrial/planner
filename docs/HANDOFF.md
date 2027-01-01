# Handoff

## 2027-01-01: move and minimize Summary columns
- Drag a column by its header (long-press on touch, or Space and arrows on its ⠿ handle) to reorder the org columns.
- "–" minimizes a column to a narrow strip (a one-line bar on a phone); click the strip to open it. A minimized column can still be dragged and still takes dropped objectives and KPIs.
- The order and minimized columns are one setting (`summary_layout` in the existing `settings` table), so every device shows the same layout. No migration.
- Decision: all four orgs always have a column and Theorem starts minimized. This replaces the "+ Theorem column" button, which forgot the column on reload.
- Rules are in `packages/domain/src/summary-layout.ts`.

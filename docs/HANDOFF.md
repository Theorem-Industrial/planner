# Handoff — T09 Design system and app shell

## Done
- Tokens in `app/globals.css` (Tailwind `@theme`): surfaces/ink/line/accent/danger, one colour per org (solid, soft tint, ink-on-tint), type scale, radii, shadows. Dark mode swaps the same variables via `prefers-color-scheme`.
- Primitives in `src/ui/` (barrel `index.ts`): `Button` (4 variants), `Chip` (org-coloured or neutral/danger), `Card`, `Checkbox` (44px row), `Sheet` (bottom sheet on mobile, centred on desktop; Escape/backdrop close, focus restore), `TabBar` (`bottom` or `rail`).
- `AppShell` now uses `TabBar`: bottom bar on iPhone, left rail on desktop; safe-area padding top and bottom.
- Tests: `primitives.test.tsx` renders each primitive, switches tabs, checks the shell. Lint, typecheck, tests (348) and `pnpm build` pass.

## Decisions
- Org colours: truda teal, theorem indigo, arena amber, personal pink. Easy to change in `globals.css` only.
- Dark mode follows the system setting only (no manual toggle yet).
- `TabBar` takes an optional `onSelect` so tab switching can be tested without a router.
- A small `.cc-checkbox` CSS rule draws the tick (Tailwind arbitrary data-URI was awkward).

## Stubbed
- Nothing.

## Found while working
- `src/features/quick-add/quick-add.tsx` has its own hand-rolled sheet, chips and buttons; it should move to `Sheet`/`Chip`/`Button`.
- Tab hrefs `/week`, `/items`, `/review` have no routes yet (404 until those tasks land).
- The shell tests in `app-shell.test.tsx` overlap a little with the new tests; fine for now.

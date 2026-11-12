# Handoff — T01 Scaffold

## Done
- Next.js 16 (App Router, Turbopack) + React 19 + TypeScript strict + Tailwind v4 (`@tailwindcss/postcss`), single pnpm app.
- Scripts: `dev`, `build`, `start`, `lint` (`eslint .`), `typecheck` (`tsc --noEmit`), `test` (`vitest run`), `test:watch`.
- ESLint flat config (`eslint.config.mjs`) using `eslint-config-next` core-web-vitals + typescript. Ignores `supabase/`, `docs/`, `attic/`, `logs/`.
- Vitest 5 + jsdom + React Testing Library + jest-dom (`vitest.config.mts`, `vitest.setup.ts`). Tests live next to code as `*.test.ts(x)` in `src/` or `app/`.
- Folders: `app/`, `src/domain`, `src/store`, `src/features` (`.gitkeep`), `src/ui`.
- Placeholder shell `src/ui/app-shell.tsx`: left rail on desktop, bottom tab bar on iPhone (safe areas, 44 px targets), Day/Week/Items/Review. Home page renders it. Smoke test in `src/ui/app-shell.test.tsx`.
- All pass: lint, typecheck, test (2 tests), build.

## Decisions
- **TypeScript pinned to `~6.0.3`, ESLint to `^9`.** Latest TS 7 and ESLint 10 break peer ranges of typescript-eslint (<6.1) and eslint-config-next's plugins. Bump when they catch up.
- Import alias `@/*` → `src/*` (tsconfig + vitest).
- Extra strictness: `noUncheckedIndexedAccess`.
- Tab links point at `/`, `/week`, `/items`, `/review`; only `/` exists for now (later tasks add the routes).
- Colours in `app/globals.css` are placeholder tokens with dark mode; T09 replaces them.

## Stubbed
- Nothing. No Supabase, no store code.

## Found while working
- `.gitignore` now also ignores `next-env.d.ts`, `*.tsbuildinfo`, `coverage/`, `out/`, `.open-next/`.

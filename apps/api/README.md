# apps/api

Home of the JSON API code (`/api/v1/*`, DIRECTIVES §6), built in P6. It is **not a separate Worker**: `apps/web` mounts it from one Next route handler (`apps/web/app/api/v1/[[...path]]/route.ts`), so the web app and the API ship as a single Worker on Workers Free. Nothing lives here yet.

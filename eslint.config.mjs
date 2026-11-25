import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

export default defineConfig([
  ...nextVitals,
  ...nextTs,
  { settings: { next: { rootDir: "apps/web/" } } },
  globalIgnores([
    "**/.next/**",
    "out/**",
    "build/**",
    "coverage/**",
    "**/.open-next/**",
    "**/next-env.d.ts",
    "attic/**",
    "logs/**",
    "supabase/**",
    "docs/**",
  ]),
]);

import { defineConfig } from 'eslint/config';
import js from '@eslint/js';
import tseslint from 'typescript-eslint';
import astro from 'eslint-plugin-astro';
import globals from 'globals';

export default defineConfig(
  {
    // public/ ships untouched (cribfin has its own inline scripts), and the legacy
    // root .html pages are being ported, so lint only what we build from
    ignores: ['dist/', '.astro/', 'node_modules/', 'public/', 'test-results/', 'playwright-report/'],
  },
  js.configs.recommended,
  ...tseslint.configs.strict,
  ...astro.configs.recommended,
  {
    languageOptions: {
      globals: { ...globals.browser },
    },
  },
  {
    files: ['*.config.{js,mjs,ts}', 'docker/**/*.{js,mjs}'],
    languageOptions: {
      globals: { ...globals.node },
    },
  },
);

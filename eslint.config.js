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
    // Google's gtag snippet is pasted as supplied, and gtag_report_conversion is
    // called from other scripts, so these rules don't apply to it. The plugin
    // lints each <script> as a virtual file under the .astro path (.ts with the
    // typescript-eslint processor), so this hits the scripts and not the frontmatter.
    files: ['src/components/ThirdPartyHead.astro/*.{js,ts}'],
    rules: {
      'prefer-rest-params': 'off',
      'no-var': 'off',
      '@typescript-eslint/no-unused-vars': 'off',
    },
  },
  {
    files: ['*.config.{js,mjs,ts}', 'docker/**/*.{js,mjs}'],
    languageOptions: {
      globals: { ...globals.node },
    },
  },
);

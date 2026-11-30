// ESLint 9 flat config.
//
// Replaces the legacy .eslintrc.json: ESLint 9 no longer reads .eslintrc files
// by default, which is why `npm run lint` failed with "Could not find config
// file". The `--ext` CLI flag was removed in the same major, so the lint script
// now relies on the `files` patterns below to pick up .ts/.tsx.
const js = require("@eslint/js");
const globals = require("globals");
const tsParser = require("@typescript-eslint/parser");
const tsPlugin = require("@typescript-eslint/eslint-plugin");
const importPlugin = require("eslint-plugin-import");

module.exports = [
  {
    ignores: ["node_modules/**", ".vite/**", "out/**", "dist/**", "binaries/**", "demodata/**"],
  },
  js.configs.recommended,
  {
    // This project has no "type": "module", so plain .js files (this config
    // included) are CommonJS and need Node globals.
    files: ["**/*.{js,cjs}"],
    languageOptions: {
      sourceType: "commonjs",
      globals: { ...globals.node },
    },
  },
  {
    files: ["**/*.{ts,tsx}"],
    languageOptions: {
      parser: tsParser,
      parserOptions: {
        ecmaVersion: "latest",
        sourceType: "module",
        ecmaFeatures: { jsx: true },
      },
      globals: {
        ...globals.browser,
        ...globals.node,
        // Magic constants injected by Forge's Vite plugin (see forge.env.d.ts).
        MAIN_WINDOW_VITE_DEV_SERVER_URL: "readonly",
        MAIN_WINDOW_VITE_NAME: "readonly",
      },
    },
    plugins: {
      "@typescript-eslint": tsPlugin,
      import: importPlugin,
    },
    settings: {
      "import/resolver": {
        typescript: { project: "./tsconfig.json", alwaysTryTypes: true },
      },
      // Was `plugin:import/electron` in the old config.
      "import/core-modules": ["electron"],
    },
    rules: {
      // `plugin:@typescript-eslint/eslint-recommended` — turns off core rules
      // that TypeScript already covers (e.g. no-undef).
      ...tsPlugin.configs["eslint-recommended"].overrides[0].rules,
      ...tsPlugin.configs.recommended.rules,
      ...importPlugin.configs.recommended.rules,
      ...importPlugin.configs.typescript.rules,
      // Treat a leading underscore as "deliberately unused" so intentional
      // placeholders (unused callback args, discarded destructured values)
      // are not reported.
      "@typescript-eslint/no-unused-vars": [
        "error",
        { argsIgnorePattern: "^_", varsIgnorePattern: "^_", caughtErrorsIgnorePattern: "^_" },
      ],
    },
  },
];

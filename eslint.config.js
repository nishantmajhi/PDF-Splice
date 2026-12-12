import js from "@eslint/js";
import pluginVue from "eslint-plugin-vue";
import globals from "globals";

export default [
  { ignores: ["dist/", ".against-original/"] },
  js.configs.recommended,
  ...pluginVue.configs["flat/essential"],
  {
    languageOptions: {
      ecmaVersion: "latest",
      sourceType: "module",
      globals: { ...globals.browser, ...globals.node },
    },
    rules: {
      // Pages are named for the tool they are (Splice, Split, Merge) and the
      // logo is Logo; none is used as a custom element in HTML, which is what
      // the rule guards against.
      "vue/multi-word-component-names": "off",
    },
  },
  {
    files: ["tests/**"],
    languageOptions: { globals: { ...globals.vitest } },
  },
];

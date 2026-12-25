import js from "@eslint/js";
import eslintPluginPrettier from "eslint-plugin-prettier/recommended";
import globals from "globals";
import reactHooks from "eslint-plugin-react-hooks";
import reactRefresh from "eslint-plugin-react-refresh";
import tseslint from "typescript-eslint";

export default tseslint.config(
  { ignores: ["dist", ".output", ".vinxi"] },
  {
    extends: [js.configs.recommended, ...tseslint.configs.recommended],
    files: ["**/*.{ts,tsx}"],
    languageOptions: {
      ecmaVersion: 2020,
      globals: globals.browser,
    },
    plugins: {
      "react-hooks": reactHooks,
      "react-refresh": reactRefresh,
    },
    rules: {
      // Só as duas regras clássicas: o "recommended" da versão 7 liga também as do React Compiler, que o projeto não usa.
      "react-hooks/rules-of-hooks": "error",
      "react-hooks/exhaustive-deps": "warn",
      "react-refresh/only-export-components": ["warn", { allowConstantExport: true }],
      "@typescript-eslint/no-unused-vars": "off",
      // Regras que o ESLint 10 passou a ligar sozinho; desligadas para manter o mesmo critério.
      "no-useless-assignment": "off",
      "preserve-caught-error": "off",
      // [SECURITY - Zero LocalStorage]: tokens e telemetria nunca persistem em disco.
      // Use @/services/session (Cookie HttpOnly em PROD / sessionStorage em DEV).
      "no-restricted-globals": [
        "error",
        {
          name: "localStorage",
          message:
            "Zero LocalStorage: use @/services/session (Cookie HttpOnly em PROD / sessionStorage em DEV).",
        },
      ],
      "no-restricted-properties": [
        "error",
        {
          object: "window",
          property: "localStorage",
          message:
            "Zero LocalStorage: use @/services/session (Cookie HttpOnly em PROD / sessionStorage em DEV).",
        },
      ],
    },
  },
  eslintPluginPrettier,
);

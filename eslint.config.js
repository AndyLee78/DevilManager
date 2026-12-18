import eslint from "@eslint/js";
import prettier from "eslint-config-prettier";
import reactHooks from "eslint-plugin-react-hooks";
import reactRefresh from "eslint-plugin-react-refresh";
import globals from "globals";
import tseslint from "typescript-eslint";

const engineImportMessage = {
  react: "engine은 React를 import할 수 없다.",
  "pixi.js": "engine은 PixiJS를 import할 수 없다.",
  zustand: "engine은 Zustand를 import할 수 없다.",
};

export default tseslint.config(
  {
    ignores: ["dist", "coverage", "node_modules", "sim", "platforms", ".claude"],
  },
  eslint.configs.recommended,
  ...tseslint.configs.recommended,
  prettier,
  {
    files: ["src/**/*.{ts,tsx}", "tests/**/*.ts", "tools/**/*.ts", "config/**/*.ts"],
    languageOptions: {
      globals: globals.browser,
    },
  },
  {
    files: ["src/**/*.{ts,tsx}"],
    plugins: {
      "react-hooks": reactHooks,
      "react-refresh": reactRefresh,
    },
    rules: {
      ...reactHooks.configs.recommended.rules,
      "react-refresh/only-export-components": ["warn", { allowConstantExport: true }],
    },
  },
  {
    files: ["src/engine/**/*.ts"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          paths: [
            { name: "react", message: engineImportMessage.react },
            { name: "pixi.js", message: engineImportMessage["pixi.js"] },
            { name: "zustand", message: engineImportMessage.zustand },
          ],
          patterns: [
            {
              group: ["@ui", "@ui/*"],
              message: "engine은 ui를 import할 수 없다.",
            },
            {
              group: ["@render", "@render/*"],
              message: "engine은 render를 import할 수 없다.",
            },
            {
              group: ["@game", "@game/*"],
              message: "engine은 game을 import할 수 없다.",
            },
            {
              group: ["@platform", "@platform/*"],
              message: "engine은 platform을 import할 수 없다.",
            },
          ],
        },
      ],
      "no-restricted-properties": [
        "error",
        {
          object: "Math",
          property: "random",
          message: "engine의 무작위는 Rng에서만 나온다.",
        },
        {
          object: "Date",
          property: "now",
          message: "engine은 Date.now를 쓸 수 없다.",
        },
        {
          object: "performance",
          property: "now",
          message: "engine은 performance.now를 쓸 수 없다.",
        },
      ],
      "no-restricted-globals": [
        "error",
        { name: "window", message: "engine은 window를 쓸 수 없다." },
        { name: "document", message: "engine은 document를 쓸 수 없다." },
      ],
    },
  },
  {
    // 기술 설계서: src/game도 엔진처럼 순수하다(UI, DOM, Math.random 금지).
    files: ["src/game/**/*.ts"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          paths: [
            { name: "react", message: "game은 React를 import할 수 없다." },
            { name: "pixi.js", message: "game은 PixiJS를 import할 수 없다." },
            { name: "zustand", message: "game은 Zustand를 import할 수 없다." },
          ],
          patterns: [
            { group: ["@ui", "@ui/*"], message: "game은 ui를 import할 수 없다." },
            { group: ["@render", "@render/*"], message: "game은 render를 import할 수 없다." },
            {
              group: ["@platform", "@platform/*"],
              message: "game은 platform을 import할 수 없다.",
            },
          ],
        },
      ],
      "no-restricted-properties": [
        "error",
        { object: "Math", property: "random", message: "game의 무작위는 Rng에서만 나온다." },
        { object: "Date", property: "now", message: "game은 Date.now를 쓸 수 없다." },
        {
          object: "performance",
          property: "now",
          message: "game은 performance.now를 쓸 수 없다.",
        },
      ],
      "no-restricted-globals": [
        "error",
        { name: "window", message: "game은 window를 쓸 수 없다." },
        { name: "document", message: "game은 document를 쓸 수 없다." },
      ],
    },
  },
  {
    // 작업 지시서 T21: 화면은 왕국의 실제 상태를 보지 않는다. 리포트(ReportView)만 받는다.
    files: ["src/ui/**/*.{ts,tsx}", "src/render/**/*.{ts,tsx}"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          paths: [
            {
              name: "@game/types",
              importNames: ["KingdomState"],
              message: "화면은 KingdomState를 import할 수 없다. IntelReport와 ReportView만 쓴다.",
            },
          ],
        },
      ],
    },
  },
);

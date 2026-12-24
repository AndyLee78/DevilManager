import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { UI, uiCssVar } from "@render/palette";

const css = readFileSync(path.join(process.cwd(), "src/ui/theme/theme.css"), "utf8");

function rootVars(): Map<string, string> {
  const root = /:root\s*\{([^}]*)\}/.exec(css)?.[1] ?? "";
  const out = new Map<string, string>();
  for (const m of root.matchAll(/(--[\w-]+)\s*:\s*([^;]+);/g)) {
    // 글자 크기(--font-…)는 screen-fit.test.ts, 화면 배율(T104)은 ui-scale.test.ts가 본다.
    if (["--ui", "--vw", "--vh"].includes(m[1]!)) continue;
    if (!m[1]!.startsWith("--font-")) out.set(m[1]!, m[2]!.trim().toLowerCase());
  }
  return out;
}

describe("화면 테마", () => {
  it("CSS 변수가 palette.ts의 UI와 같은 값이다", () => {
    const vars = rootVars();
    for (const [key, value] of Object.entries(UI)) {
      expect(vars.get(uiCssVar(key as keyof typeof UI)), key).toBe(value.toLowerCase());
    }
    expect(vars.size).toBe(Object.keys(UI).length);
  });

  it("theme.css의 색은 :root 변수 밖에서 #000 말고는 직접 쓰지 않는다", () => {
    const outside = css.replace(/:root\s*\{[^}]*\}/, "");
    const hexes = [...outside.matchAll(/#[0-9a-fA-F]{3,8}\b/g)].map((m) => m[0].toLowerCase());
    expect(hexes.filter((h) => h !== "#000")).toEqual([]);
  });
});

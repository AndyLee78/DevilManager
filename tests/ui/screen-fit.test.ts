import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { MIN_TOUCH_PX } from "@render/layout";

/** 화면 점검(6단계 T89)에서 정한 두 하한이 다시 내려가지 않게 한다. */

/** 글자 크기 네 가지(T97). 도트가 딱 맞는 글꼴 크기의 정수 배만 쓴다. */
const TYPE_SCALE = {
  note: [12, "Galmuri11", 12],
  body: [15, "Galmuri14", 15],
  title: [20, "Galmuri9", 10],
  display: [30, "Galmuri14", 15],
} as const;

const SRC = join(process.cwd(), "src");
const cssFiles = readdirSync(SRC, { recursive: true, encoding: "utf8" }).filter((f) =>
  f.endsWith(".css"),
);

describe("화면 점검의 하한", () => {
  it.each(cssFiles)("%s는 정한 글자 크기만 쓴다", (file) => {
    const css = readFileSync(join(SRC, file), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
    const sizes = [...css.matchAll(/font-size:\s*([^;]+);/g)].map((m) => m[1]);
    expect(sizes.filter((v) => v !== "inherit")).toEqual([]);
    const fonts = [...css.matchAll(/[\s;{]font:\s*([^;]+);/g)].map((m) => m[1]!);
    const known = Object.keys(TYPE_SCALE).map((k) => `var(--font-${k})`);
    expect(fonts.filter((v) => v !== "inherit" && !known.includes(v))).toEqual([]);
  });

  it("크기마다 도트가 딱 맞는 글꼴을 쓴다", () => {
    const css = readFileSync(join(SRC, "ui/theme/theme.css"), "utf8");
    const found = [...css.matchAll(/--font-(\w+): (\d+)px\/[\d.]+ "(\w+)"/g)];
    expect(found).toHaveLength(Object.keys(TYPE_SCALE).length);
    for (const [, name, px, family] of found) {
      const [size, font, native] = TYPE_SCALE[name as keyof typeof TYPE_SCALE];
      expect([Number(px), family]).toEqual([size, font]);
      expect(size % native).toBe(0);
    }
  });

  it("손가락으로 쓰는 화면의 규칙은 44px이고 맨 나중에 읽는다", () => {
    const css = readFileSync(join(SRC, "ui/theme/touch.css"), "utf8");
    expect(css).toContain("@media (max-height: 520px), (pointer: coarse)");
    const heights = [...css.matchAll(/min-(?:height|width):\s*(\d+)px/g)].map((m) => Number(m[1]));
    expect(new Set(heights)).toEqual(new Set([MIN_TOUCH_PX]));
    const imports = readFileSync(join(SRC, "main.tsx"), "utf8").match(/import "[^"]+\.css";/g);
    expect(imports?.at(-1)).toContain("touch.css");
  });
});

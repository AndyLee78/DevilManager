import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { MIN_TOUCH_PX } from "@render/layout";

/** 화면 점검(6단계 T89)에서 정한 두 하한이 다시 내려가지 않게 한다. */

/** 도트 글꼴 Galmuri11이 뭉개지지 않는 크기이자 휴대폰에서 읽히는 하한(px). */
const MIN_FONT_PX = 12;

const SRC = join(process.cwd(), "src");
const cssFiles = readdirSync(SRC, { recursive: true, encoding: "utf8" }).filter((f) =>
  f.endsWith(".css"),
);

describe("화면 점검의 하한", () => {
  it.each(cssFiles)("%s의 글자는 12px 이상이다", (file) => {
    const css = readFileSync(join(SRC, file), "utf8");
    const sizes = [...css.matchAll(/font-size:\s*([\d.]+)px/g)].map((m) => Number(m[1]));
    expect(sizes.filter((n) => n < MIN_FONT_PX)).toEqual([]);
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

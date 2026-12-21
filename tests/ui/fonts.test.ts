import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

/** 배포하는 글꼴(6단계 완료 판정 준비): 화면이 쓰는 것만 담고, 라이선스를 함께 낸다. */

const read = (path: string) => readFileSync(join(process.cwd(), path), "utf8");
const names = (text: string) => new Set(text.match(/Galmuri\d+/g));

describe("배포하는 글꼴", () => {
  const fonts = read("src/ui/theme/fonts.css");

  it("화면이 쓰는 글꼴과 선언한 글꼴이 같다", () => {
    const used = readdirSync(join(process.cwd(), "src"), { recursive: true, encoding: "utf8" })
      .filter((f) => f.endsWith(".css") && !f.endsWith("fonts.css"))
      .flatMap((f) => read(join("src", f)).match(/font-family:[^;]+;/g) ?? [])
      .join("\n");
    const declared = (fonts.match(/font-family:[^;]+;/g) ?? []).join("\n");
    expect(names(declared)).toEqual(names(used));
  });

  it("woff2만 담는다", () => {
    const files = [...fonts.matchAll(/url\("([^"]+)"\)/g)].map((m) => m[1]!);
    expect(files.length).toBeGreaterThan(0);
    expect(files.filter((f) => !f.endsWith(".woff2"))).toEqual([]);
  });

  it("라이선스를 배포 폴더에 함께 낸다", () => {
    expect(read("public/licenses/Galmuri-OFL.txt")).toBe(read("LICENSES/Galmuri-OFL.md"));
  });
});

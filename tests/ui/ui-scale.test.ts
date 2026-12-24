import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { uiScale } from "@ui/theme/uiScale";

/** 큰 화면에 맞춰 키우기(T104). */

describe("화면 배율", () => {
  it("기준보다 작은 화면과 휴대폰은 그대로 둔다", () => {
    for (const [w, h] of [
      [390, 844],
      [844, 390],
      [1024, 768],
      [1280, 720],
      [2560, 600],
    ] as const) {
      expect(uiScale(w, h), `${w}x${h}`).toBe(1);
    }
  });

  it("큰 화면은 가로와 세로가 모두 들어가는 만큼만 키운다", () => {
    expect(uiScale(1920, 950)).toBe(1.3);
    expect(uiScale(2560, 1430)).toBe(2);
    expect(uiScale(3840, 2000)).toBe(2.8);
    // 옆으로 긴 화면은 높이가 정한다.
    expect(uiScale(3440, 1300)).toBe(1.8);
  });

  it("스타일은 vw·vh를 바로 쓰지 않는다. 배율만큼 넘치기 때문이다", () => {
    const root = path.join(process.cwd(), "src");
    const files = readdirSync(root, { recursive: true, encoding: "utf8" });
    for (const file of files.filter((f) => f.endsWith(".css"))) {
      const css = readFileSync(path.join(root, file), "utf8").replace(
        /--v[wh]: calc\(1v[wh].*/g,
        "",
      );
      expect(css.match(/\d(?:d|s|l)?v(?:w|h|min|max)\b/g), file).toBeNull();
    }
  });
});

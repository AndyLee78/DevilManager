import { describe, expect, it } from "vitest";
import { loadContent } from "@content/load";
import type { EndingKind } from "@game/types";
import { ENDING_H, ENDING_W, endingFrame, finaleFlag, type EndingArt } from "@render/art/ending";
import { ENDING_PAL } from "@render/palette";
import type { Raster } from "@render/art/raster";

/** 엔딩 장면(T109). */

const coats = loadContent().kingdoms.map((k) => k.colors);
const art = (kind: EndingKind, ruined: number, vassal: number): EndingArt => ({
  kind,
  ruined,
  coats: coats.slice(0, vassal),
});

function count(r: Raster, hex: string): number {
  let n = 0;
  for (let y = 0; y < r.height; y++) for (let x = 0; x < r.width; x++) if (r.is(x, y, hex)) n += 1;
  return n;
}

describe("엔딩 장면", () => {
  it("세 엔딩이 서로 다르고, 빈 곳이 없고, 같은 때면 같은 그림이다", () => {
    const frames = [art("ruins", 9, 3), art("bloodline", 2, 10), art("twoThrones", 6, 6)].map((a) =>
      endingFrame(a, 1),
    );
    expect(new Set(frames.map((f) => f.hash())).size).toBe(3);
    for (const f of frames) {
      expect([f.width, f.height]).toEqual([ENDING_W, ENDING_H]);
      expect(f.data.filter((_, i) => i % 4 === 3).every((a) => a === 255)).toBe(true);
    }
    expect(endingFrame(art("ruins", 9, 3), 1).hash()).toBe(frames[0]!.hash());
  });

  it("폐허의 마왕: 켜져 있던 성의 불이 모두 꺼진다", () => {
    const lit = count(endingFrame(art("ruins", 9, 3), 0), ENDING_PAL.window);
    const dark = count(endingFrame(art("ruins", 9, 3), 1), ENDING_PAL.window);
    // 끝에는 떠다니는 불티만 남는다.
    expect(lit).toBeGreaterThan(9 * 10);
    expect(dark).toBeLessThan(30);
  });

  it("혈통의 마왕: 속국마다 그 나라 색의 깃발이 걸린다", () => {
    const a = art("bloodline", 4, 8);
    const start = endingFrame(a, 0);
    const end = endingFrame(a, 1);
    for (const [bright] of a.coats) {
      expect(count(start, bright)).toBe(0);
      expect(count(end, bright)).toBeGreaterThan(50);
    }
    expect(count(end, coats[9]![0])).toBe(0);
  });

  it("기록이 없는 옛 판처럼 속국을 몰라도 그려진다", () => {
    expect(() => endingFrame(art("bloodline", 0, 0), 1)).not.toThrow();
    expect(() => endingFrame(art("twoThrones", 0, 0), 0)).not.toThrow();
  });

  it("최종전 깃발은 나라의 소속색이다", () => {
    for (const coat of coats) expect(count(finaleFlag(coat), coat[0])).toBeGreaterThan(300);
  });
});

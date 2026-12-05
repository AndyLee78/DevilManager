import { describe, expect, it } from "vitest";
import { BUST_H, BUST_W, bustLook } from "@render/art/bust";
import { portraitFor } from "@render/art/portrait";
import { BUST } from "@render/palette";

describe("결투 흉상과 portraitFor", () => {
  it("초상 파일이 없으면 픽셀 흉상을 돌려준다", () => {
    const p = portraitFor("gen-a1", "a");
    expect(p.kind).toBe("pixel");
    if (p.kind === "pixel") {
      expect(p.raster.width).toBe(BUST_W);
      expect(p.raster.height).toBe(BUST_H);
    }
  });

  it("같은 id면 같은 흉상이고, 진영에 따라 악마와 사람으로 나뉜다", () => {
    const a1 = portraitFor("gen-x", "a");
    const a2 = portraitFor("gen-x", "a");
    const b = portraitFor("gen-x", "b");
    if (a1.kind !== "pixel" || a2.kind !== "pixel" || b.kind !== "pixel") throw new Error("pixel");
    expect(a1.raster.hash()).toBe(a2.raster.hash());
    expect(a1.raster.hash()).not.toBe(b.raster.hash());
    expect(bustLook("gen-x", "a").demon).toBe(true);
    expect(bustLook("gen-x", "b").demon).toBe(false);
  });

  it("악마 흉상에는 뿔 색이 있고 사람 흉상에는 없다", () => {
    const has = (side: "a" | "b") => {
      const p = portraitFor("gen-y", side);
      if (p.kind !== "pixel") throw new Error("pixel");
      for (let y = 0; y < BUST_H; y++) {
        for (let x = 0; x < BUST_W; x++) if (p.raster.is(x, y, BUST.horn)) return true;
      }
      return false;
    };
    expect(has("a")).toBe(true);
    expect(has("b")).toBe(false);
  });
});

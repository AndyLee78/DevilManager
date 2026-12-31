import { describe, expect, it } from "vitest";
import { BACKDROPS, bakeBackdropRaster, bakeTallBackdropRaster } from "@render/art/backdrop";
import { DUNGEON_PAL, FIELD_PAL, SIEGE_PAL } from "@render/palette";
import { parseHex } from "@render/art/raster";
import { TALL, TOP } from "@render/layout";

const PALETTE = { field: FIELD_PAL, dungeon: DUNGEON_PAL, siege: SIEGE_PAL } as const;

describe("전투 배경", () => {
  it.each(BACKDROPS)("%s: 색이 16개 이하이고 모두 palette.ts에서 온다", (id) => {
    const r = bakeBackdropRaster(id);
    expect(r.colorCount()).toBeLessThanOrEqual(16);
    const allowed = new Set(
      Object.values(PALETTE[id]).map((hex) => {
        const [a, b, c] = parseHex(hex);
        return (a << 16) | (b << 8) | c;
      }),
    );
    expect(Object.keys(PALETTE[id]).length).toBeLessThanOrEqual(16);
    for (let i = 0; i < r.data.length; i += 4) {
      expect(r.data[i + 3]).toBe(255);
      const packed = (r.data[i]! << 16) | (r.data[i + 1]! << 8) | r.data[i + 2]!;
      if (!allowed.has(packed)) {
        throw new Error(`${id}: palette 밖 색 ${packed.toString(16)} at ${i / 4}`);
      }
    }
  });

  it("같은 시드면 같은 그림이다(픽셀 해시 고정)", () => {
    const hashes = Object.fromEntries(BACKDROPS.map((id) => [id, bakeBackdropRaster(id).hash()]));
    expect(hashes).toMatchSnapshot();
    expect(new Set(Object.values(hashes)).size).toBe(BACKDROPS.length);
  });

  it.each([...BACKDROPS, "defense"] as const)(
    "%s: 세로 전장의 그림은 빈 곳이 없고 가운데 줄이 하나다(T165)",
    (id) => {
      const r = bakeTallBackdropRaster(id);
      expect([r.width, r.height]).toEqual([TALL.w, TALL.h]);
      for (let i = 3; i < r.data.length; i += 4) expect(r.data[i]).toBe(255);
      const line = PALETTE[id === "defense" ? "siege" : id].line;
      const columns = Array.from({ length: r.width }, (_, x) => x).filter((x) =>
        [0, 4, 8, 12, 16].every((dy) => r.is(x, TOP + dy, line)),
      );
      expect(columns).toEqual([TALL.midX]);
    },
  );
});

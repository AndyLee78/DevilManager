import { describe, expect, it } from "vitest";
import { FLAG_FRAMES, titleBackdrop, titleFlag, titleFog } from "@render/art/title";
import { TITLE_PAL } from "@render/palette";
import { parseHex } from "@render/art/raster";

const allowed = new Set(
  Object.values(TITLE_PAL).map((hex) => {
    const [a, b, c] = parseHex(hex);
    return (a << 16) | (b << 8) | c;
  }),
);

function usedColors(data: Uint8ClampedArray): Set<number> {
  const out = new Set<number>();
  for (let i = 0; i < data.length; i += 4) {
    if (data[i + 3] === 0) continue;
    out.add((data[i]! << 16) | (data[i + 1]! << 8) | data[i + 2]!);
  }
  return out;
}

describe("타이틀 그림", () => {
  it("팔레트가 16색 이하이고 모든 그림이 그 팔레트만 쓴다", () => {
    expect(Object.keys(TITLE_PAL).length).toBeLessThanOrEqual(16);
    const layers = [
      titleBackdrop(),
      titleFog(),
      ...Array.from({ length: FLAG_FRAMES }, (_, i) => titleFlag(i)),
    ];
    for (const layer of layers) {
      for (const c of usedColors(layer.data)) expect(allowed.has(c), c.toString(16)).toBe(true);
    }
    expect(titleBackdrop().colorCount()).toBeLessThanOrEqual(16);
  });

  it("같은 시드면 같은 그림이고, 깃발 프레임은 서로 다르다", () => {
    expect(titleBackdrop().hash()).toBe(titleBackdrop().hash());
    expect({ backdrop: titleBackdrop().hash(), fog: titleFog().hash() }).toMatchSnapshot();
    const flags = Array.from({ length: FLAG_FRAMES }, (_, i) => titleFlag(i).hash());
    expect(new Set(flags).size).toBe(FLAG_FRAMES);
  });
});

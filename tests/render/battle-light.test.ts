import { describe, expect, it } from "vitest";
import { BACKDROPS } from "@render/art/backdrop";
import { litPixels, rimLight } from "@render/battle/light/bake";
import { LAMPS, emberGlows, lampGlows, strikeGlows } from "@render/battle/light/glows";
import { canvasScaling } from "@render/battle/light/LightRig";
import type { TimelineCue } from "@render/battle/timeline";
import { TALL, WIDE } from "@render/layout";
import { STRIKE_LIGHT } from "@render/palette";

const where = (id: string) =>
  id === "a1"
    ? { x: 200, y: 100, side: "a" as const }
    : id === "b1"
      ? { x: 400, y: 136, side: "b" as const }
      : undefined;

const cues: TimelineCue[] = [
  { kind: "projectile", at: 500, src: "a1", dst: "b1", style: "line", crit: false, dur: 280 },
  { kind: "damageNum", at: 1000, unitId: "b1", amount: 30, crit: false, covered: 0 },
  { kind: "damageNum", at: 2000, unitId: "b1", amount: 80, crit: true, covered: 0 },
  { kind: "healNum", at: 3000, unitId: "a1", amount: 12 },
];

const at = (t: number, calm = false) => strikeGlows(cues, t, where, calm);

describe("싸움이 내는 빛(T96)", () => {
  it("이미 재생된 장면에서만 나온다", () => {
    expect(at(499)).toEqual([]);
    expect(at(999)).toEqual([]);
    expect(at(1000).length).toBeGreaterThan(0);
    expect(at(1500)).toEqual([]);
  });

  it("같은 시각이면 같은 빛이라 일시정지하면 멈춘다", () => {
    expect(at(1040)).toEqual(at(1040));
  });

  it("맞은 부대의 발밑을 비추고 치명타가 더 넓고 밝다", () => {
    const hit = at(1000).find((g) => g.layer === "ground")!;
    const crit = at(2000).find((g) => g.layer === "ground")!;
    expect(hit.x).toBe(400);
    expect(crit.r).toBeGreaterThan(hit.r);
    expect(crit.alpha).toBeGreaterThan(hit.alpha);
  });

  it("치유는 초록이고 불빛이 튀지 않는다", () => {
    expect(at(3000).map((g) => [g.color, g.layer])).toEqual([[STRIKE_LIGHT.heal, "ground"]]);
  });

  it("부딪히는 불빛은 0.1초를 넘지 않는다", () => {
    expect(at(1099).some((g) => g.layer === "air")).toBe(true);
    expect(at(1100).some((g) => g.layer === "air")).toBe(false);
  });

  it("화살의 빛은 쏜 곳에서 맞는 곳으로 간다", () => {
    expect(at(500)[0]).toMatchObject({ x: 200, y: 86 });
    expect(at(779)[0]!.x).toBeGreaterThan(399);
    expect(at(780)).toEqual([]);
  });

  it("화면에 없는 부대에는 빛이 없다", () => {
    expect(strikeGlows(cues, 1000, () => undefined, false)).toEqual([]);
  });

  it("번쩍임을 줄이면 튀는 불빛과 불티가 없고 땅의 빛은 약해진다", () => {
    const calm = at(2000, true);
    expect(calm.map((g) => g.layer)).toEqual(["ground"]);
    expect(calm[0]!.alpha).toBeLessThan(at(2000)[0]!.alpha);
    expect(emberGlows("field", 1234, true)).toEqual([]);
  });
});

describe("배경의 빛(T96)", () => {
  it.each(BACKDROPS)("%s: 불의 자리마다 빛이 있고, 번쩍임을 줄이면 일렁이지 않는다", (place) => {
    expect(lampGlows(place, 0, false)).toHaveLength(LAMPS[place].length * 2);
    expect(lampGlows(place, 0, true)).toEqual(lampGlows(place, 777, true));
  });

  it("세로 전장에서는 잘려 나간 불의 빛을 두지 않는다(T166)", () => {
    // 던전의 횃불 넷 가운데 둘은 그림 안에, 둘은 빛이 닿는 바로 바깥에 있다.
    const inside = lampGlows("dungeon", 0, true, TALL).filter((g) => g.x >= 0 && g.x < TALL.w);
    expect(inside.map((g) => g.x)).toEqual([100, 100, 260, 260]);
    for (const place of BACKDROPS) {
      for (const g of lampGlows(place, 0, true, TALL)) {
        expect(g.x).toBeGreaterThanOrEqual(-130);
        expect(g.x).toBeLessThanOrEqual(TALL.w + 130);
      }
    }
  });

  it.each([WIDE, TALL])("$id: 불티는 전장의 너비를 벗어나지 않는다", (layout) => {
    for (let now = 0; now < 20000; now += 370) {
      for (const g of emberGlows("siege", now, false, layout)) {
        expect(g.x).toBeLessThan(layout.w);
        expect(g.alpha).toBeLessThanOrEqual(0.6);
      }
    }
  });
});

describe("병사의 가장자리 빛(T96)", () => {
  const SIZE = 9;
  /** 가운데 7×7이 회색으로 찬 그림. */
  const block = () => {
    const px = new Uint8ClampedArray(SIZE * SIZE * 4);
    for (let y = 1; y < 8; y++) {
      for (let x = 1; x < 8; x++) px.set([60, 60, 60, 255], (y * SIZE + x) * 4);
    }
    return px;
  };
  const sum = (px: Uint8ClampedArray, x: number, y: number) => {
    const i = (y * SIZE + x) * 4;
    return px[i]! + px[i + 1]! + px[i + 2]!;
  };

  it("실루엣과 몸 안쪽은 그대로다", () => {
    const src = block();
    const lit = litPixels(src, SIZE, SIZE, rimLight("field", "a", true));
    for (let i = 3; i < src.length; i += 4) expect(lit[i]).toBe(src[i]);
    expect(sum(lit, 4, 4)).toBe(180);
    expect(sum(lit, 0, 0)).toBe(0);
  });

  it("두 군대는 저마다 등 뒤에서 빛을 받고, 맞으면 앞쪽도 밝아진다", () => {
    const a = litPixels(block(), SIZE, SIZE, rimLight("field", "a", false));
    const b = litPixels(block(), SIZE, SIZE, rimLight("field", "b", false));
    const struck = litPixels(block(), SIZE, SIZE, rimLight("field", "a", true));
    expect(sum(a, 2, 4)).toBeGreaterThan(180);
    expect(sum(a, 6, 4)).toBe(180);
    expect(sum(b, 6, 4)).toBeGreaterThan(180);
    expect(sum(b, 2, 4)).toBe(180);
    expect(sum(struck, 6, 4)).toBeGreaterThan(180);
  });
});

describe("전장 캔버스의 크기 맞춤(T96)", () => {
  it("두 배보다 작게 보일 때만 부드럽게 줄인다", () => {
    expect(canvasScaling(2, 1)).toBe("pixelated");
    expect(canvasScaling(1, 2)).toBe("pixelated");
    expect(canvasScaling(1.25, 1)).toBe("auto");
  });
});

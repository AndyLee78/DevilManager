import { describe, expect, it } from "vitest";
import { loadContent } from "@content/load";
import { CREST, flagRects } from "@render/art/flag";
import { PLAYER_FLAG } from "@render/art/mapTerrain";
import { parseHex } from "@render/art/raster";
import { FLAG_SIDE, PAL_BASE, TROOP_COLORS } from "@render/palette";
import { resolvePalette } from "@render/sprites";

/** T83: 소속색은 서로, 병종 색, 플레이어의 보라와 헷갈리지 않는다. */

const content = loadContent();

/** CIELAB(D65). 두 점의 거리는 눈에 보이는 색 차이에 가깝다. */
function lab(hex: string): [number, number, number] {
  const [r, g, b] = parseHex(hex).map((v) => {
    const c = v / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  }) as [number, number, number];
  const f = (t: number) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116);
  const x = f((0.4124 * r + 0.3576 * g + 0.1805 * b) / 0.95047);
  const y = f(0.2126 * r + 0.7152 * g + 0.0722 * b);
  const z = f((0.0193 * r + 0.1192 * g + 0.9505 * b) / 1.08883);
  return [116 * y - 16, 500 * (x - y), 200 * (y - z)];
}

function distance(a: string, b: string): number {
  const p = lab(a);
  const q = lab(b);
  return Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]);
}

const armies: [string, string][] = [
  ...content.kingdoms.map((k): [string, string] => [k.id, k.colors[0]]),
  ...Object.entries(content.campaign.armyColors).map(([id, c]): [string, string] => [id, c[0]]),
];

describe("소속색", () => {
  it("군대 14개의 색이 서로 멀다", () => {
    expect(armies).toHaveLength(14);
    armies.forEach(([a, ca], i) => {
      for (const [b, cb] of armies.slice(i + 1)) {
        expect(distance(ca, cb), `${a}-${b}`).toBeGreaterThan(28);
      }
    });
  });

  it("병종 색, 금색 문장, 플레이어의 보라와 멀다", () => {
    const others = [
      ...Object.values(TROOP_COLORS).map((c) => c[0]),
      PAL_BASE.g,
      FLAG_SIDE.a,
      PLAYER_FLAG[0],
    ];
    for (const [id, c] of armies) {
      for (const o of others) expect(distance(c, o), `${id}-${o}`).toBeGreaterThan(18);
    }
  });

  it("군복만 소속색으로 바뀌고 병종 색과 살갗은 그대로다", () => {
    const coat = content.kingdoms[0]!.colors;
    const plain = resolvePalette("shield", "b");
    expect(resolvePalette("shield", "b", coat)).toEqual({ ...plain, h: coat[0], H: coat[1] });
  });
});

describe("깃발", () => {
  it("문장의 금색이 모든 군대의 깃발 천에서 읽힌다", () => {
    const cloths = [
      ...content.kingdoms.map((k) => k.colors[1]),
      ...Object.values(content.campaign.armyColors).map((c) => c[1]),
    ];
    for (const c of cloths) expect(distance(c, PAL_BASE.g), c).toBeGreaterThan(40);
  });

  it("소속색 천에 병종 색 한 줄이 있고, 장군 부대만 금색 문장이 있다", () => {
    const coat = content.kingdoms[0]!.colors;
    for (const side of ["a", "b"] as const) {
      const plain = flagRects(side, "archer", { general: false, coat });
      const led = flagRects(side, "archer", { general: true, coat });
      expect(plain.map((r) => r.color)).toContain(coat[0]);
      expect(plain.map((r) => r.color)).toContain(TROOP_COLORS.archer![0]);
      expect(plain.some((r) => r.color === PAL_BASE.g)).toBe(false);
      const crest = led.filter((r) => r.color === PAL_BASE.g);
      expect(crest).toHaveLength(CREST.join("").replaceAll(".", "").length);
      // 문장은 천 안에 있고 병종 색 줄을 덮지 않는다.
      const cloth = led.find((r) => r.color === coat[1])!;
      for (const p of crest) {
        expect(p.x).toBeGreaterThanOrEqual(cloth.x);
        expect(p.x).toBeLessThan(cloth.x + cloth.w);
        expect(p.y).toBeGreaterThanOrEqual(cloth.y);
        expect(p.y).toBeLessThan(cloth.y + cloth.h - 1);
      }
    }
  });
});

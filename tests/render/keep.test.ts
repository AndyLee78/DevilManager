import { describe, expect, it } from "vitest";
import { loadContent } from "@content/load";
import type { KeepView } from "@game/keepView";
import { KEEP_ANCHORS, KEEP_H, KEEP_W, bakeKeep } from "@render/art/keep";

/** 6단계 K2: 거점 성채 그림. 같은 값이면 같은 그림, 시설이 바뀌면 그림이 바뀐다. */

const content = loadContent();
const base: KeepView = {
  season: 0,
  wall: 0,
  training: 1,
  barracks: 1,
  manor: 1,
  tutors: 0,
  workshop: false,
  building: null,
  away: false,
};
const SKY = ["#0c0a16", "#140f22", "#1e1630", "#9d927e"];

describe("거점 성채 그림", () => {
  const first = bakeKeep(base);

  it("640×360, 같은 값이면 같은 그림", () => {
    expect(first.width).toBe(KEEP_W);
    expect(first.height).toBe(KEEP_H);
    expect(bakeKeep({ ...base }).hash()).toBe(first.hash());
  });

  it("시설을 지으면 그림이 바뀐다", () => {
    const changes: Partial<KeepView>[] = [
      { wall: 1 },
      { training: 2 },
      { barracks: 2 },
      { manor: 2 },
      { tutors: 1 },
      { workshop: true },
      { building: "workshop" },
      { building: "training" },
      { building: "wall" },
      { away: true },
    ];
    for (const c of changes) {
      expect(bakeKeep({ ...base, ...c }).hash(), JSON.stringify(c)).not.toBe(first.hash());
    }
  });

  it("네 계절이 모두 다르다", () => {
    const hashes = new Set([0, 1, 2, 3].map((s) => bakeKeep({ ...base, season: s as 0 }).hash()));
    expect(hashes.size).toBe(4);
  });

  it("제한 팔레트: 어느 계절이든 색이 32가지를 넘지 않는다", () => {
    for (const season of [0, 1, 2, 3] as const) {
      const full = bakeKeep({
        season,
        wall: 4,
        training: 5,
        barracks: 5,
        manor: 3,
        tutors: 3,
        workshop: true,
        building: "manor",
        away: false,
      });
      expect(full.colorCount(), String(season)).toBeLessThanOrEqual(32);
    }
  });

  it("keep.json의 장소 자리는 그림의 건물 자리(KEEP_ANCHORS)를 따른다", () => {
    for (const p of content.keep.places) {
      const a = KEEP_ANCHORS[p.id];
      expect(a, p.id).toBeDefined();
      expect(Math.abs(p.x - a!.x), p.id).toBeLessThanOrEqual(0.5);
      expect(Math.abs(p.y - a!.y), p.id).toBeLessThanOrEqual(0.5);
    }
  });

  it("장소 표지 자리는 하늘이 아니라 성채나 땅 위에 있다", () => {
    for (const p of content.keep.places) {
      const x = Math.round((p.x / 100) * KEEP_W);
      const y = Math.round((p.y / 100) * KEEP_H);
      for (const c of SKY) expect(first.is(x, y, c), `${p.id} ${c}`).toBe(false);
    }
  });
});

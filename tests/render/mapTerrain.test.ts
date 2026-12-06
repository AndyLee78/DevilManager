import { describe, expect, it } from "vitest";
import { loadContent } from "@content/load";
import { MAP_H, MAP_W, bakeMapTerrain, drawMapIcons, roadMidpoint } from "@render/art/mapTerrain";

/** 3단계 T34: 도트 지형 지도(기획서 24.1.1절, docs/style/retro-mockup.html 1장). */

const content = loadContent();
const nodes = content.map.nodes;
const edges = content.map.edges;
const WATER = ["#16244a", "#203c68", "#30608a", "#1a2e52", "#3a6a9a"];

describe("도트 지형 지도", () => {
  const base = bakeMapTerrain(nodes, edges);

  it("같은 노드·길에서 같은 그림이 나온다", () => {
    expect(base.width).toBe(MAP_W);
    expect(base.height).toBe(MAP_H);
    expect(bakeMapTerrain(nodes, edges).hash()).toBe(base.hash());
  });

  it("모든 노드가 물이 아닌 땅 위에 있다", () => {
    for (const n of nodes) {
      const x = Math.round((n.x / 100) * MAP_W);
      const y = Math.round((n.y / 100) * MAP_H);
      for (const w of WATER) expect(base.is(x, y, w), `${n.id} ${w}`).toBe(false);
    }
  });

  it("노드 그림과 안개는 지형 복사본에만 얹는다", () => {
    const before = base.hash();
    const icons = drawMapIcons(base, [
      { id: "home", x: 22, y: 60, icon: "home" },
      { id: "kron", x: 80, y: 30, icon: "castle", fog: true },
    ]);
    expect(base.hash()).toBe(before);
    expect(icons.hash()).not.toBe(before);
    // 안개 한가운데는 대부분 안개색이다.
    const cx = Math.round(0.8 * MAP_W);
    const cy = Math.round(0.3 * MAP_H);
    let fog = 0;
    for (let i = 0; i < 16; i++)
      if (icons.is(cx - 30 + (i % 4), cy + (i >> 2), "#0e0b14")) fog += 1;
    expect(fog).toBeGreaterThan(8);
  });

  it("길 가운데 점은 두 노드 사이에 있다", () => {
    const a = nodes.find((n) => n.id === "home")!;
    const b = nodes.find((n) => n.id === "bern")!;
    const m = roadMidpoint(a, b);
    expect(m.x).toBeGreaterThan(Math.min(a.x, b.x));
    expect(m.x).toBeLessThan(Math.max(a.x, b.x));
  });
});

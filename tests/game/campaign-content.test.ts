import { describe, expect, it } from "vitest";
import { loadContent } from "@content/load";

/** 2단계 T14: 데이터 명세 8.3 콘텐츠 파일끼리 맞물리는지 본다. */

const content = loadContent();

describe("캠페인 콘텐츠", () => {
  const nodeIds = new Set(content.map.nodes.map((n) => n.id));

  it("지도: 본거지 하나, 왕국과 던전 노드가 정의 파일과 같다 (기획서 10.3절)", () => {
    expect(content.map.nodes.filter((n) => n.kind === "home")).toHaveLength(1);
    const kingdomNodes = content.map.nodes.filter((n) => n.kind === "kingdom").map((n) => n.id);
    const dungeonNodes = content.map.nodes.filter((n) => n.kind === "dungeon").map((n) => n.id);
    expect(kingdomNodes.sort()).toEqual(content.kingdoms.map((k) => k.id).sort());
    expect(dungeonNodes.sort()).toEqual(content.dungeons.map((d) => d.id).sort());
    expect(new Set(nodeIds).size).toBe(content.map.nodes.length);
  });

  it("지도: 길은 있는 노드끼리 잇고, 모든 노드가 본거지와 이어진다", () => {
    const adj = new Map<string, string[]>();
    for (const e of content.map.edges) {
      expect(nodeIds.has(e.a), e.a).toBe(true);
      expect(nodeIds.has(e.b), e.b).toBe(true);
      expect(e.a).not.toBe(e.b);
      adj.set(e.a, [...(adj.get(e.a) ?? []), e.b]);
      adj.set(e.b, [...(adj.get(e.b) ?? []), e.a]);
    }
    const seen = new Set(["home"]);
    const queue = ["home"];
    while (queue.length > 0) {
      for (const next of adj.get(queue.shift()!) ?? []) {
        if (!seen.has(next)) {
          seen.add(next);
          queue.push(next);
        }
      }
    }
    expect(seen.size).toBe(nodeIds.size);
  });

  it("지도: 프로토타입 지도의 길과 주수 (기획서 10.3절)", () => {
    const weeks = (a: string, b: string) =>
      content.map.edges.find((e) => (e.a === a && e.b === b) || (e.a === b && e.b === a))?.weeks;
    expect(weeks("home", "edel")).toBe(2);
    expect(weeks("home", "bern")).toBe(1);
    expect(weeks("bern", "kron")).toBe(2);
    expect(weeks("home", "ruinedWatch")).toBe(1);
    expect(weeks("home", "jackalDen")).toBe(2);
    expect(weeks("bern", "kronCanal")).toBe(1);
    expect(weeks("kron", "kronCanal")).toBe(1);
  });

  it("왕국: 약소국 3개, 문화는 작업 지시서대로", () => {
    const byId = Object.fromEntries(content.kingdoms.map((k) => [k.id, k]));
    expect(byId.edel?.cultures).toEqual(["horse"]);
    expect(byId.bern?.cultures).toEqual(["knight"]);
    expect(byId.kron?.cultures).toEqual(["arcane", "merchant"]);
    for (const k of content.kingdoms) expect(k.size).toBe("minor");
  });

  it("던전: 우두머리 칸에 부대가 있고 칸이 겹치지 않는다", () => {
    for (const d of content.dungeons) {
      const cells = d.army.units.map((u) => u.cell);
      expect(new Set(cells).size, d.id).toBe(cells.length);
      expect(cells.length).toBeLessThanOrEqual(content.balance.grid.fieldSize);
      expect(cells, d.id).toContain(d.army.bossCell);
      if (d.targetKingdom !== undefined) {
        expect(content.kingdoms.map((k) => k.id)).toContain(d.targetKingdom);
      }
    }
  });

  it("던전: 보급로 던전은 크론을 노리고 능력 50~55", () => {
    const supply = content.dungeons.filter((d) => d.kind === "supply");
    expect(supply.map((d) => d.targetKingdom)).toEqual(["kron"]);
    for (const u of supply[0]!.army.units) {
      expect(u.ability).toBeGreaterThanOrEqual(50);
      expect(u.ability).toBeLessThanOrEqual(55);
    }
  });

  it("문화: 기획서 10.2절 전술 성향표", () => {
    expect(content.cultures.knight).toEqual({ bulwark: 5, wedge: 3, wings: 2 });
    expect(content.cultures.horse).toEqual({ bulwark: 2, wedge: 2, wings: 6 });
    expect(content.cultures.arcane).toEqual({ bulwark: 2, wedge: 6, wings: 2 });
    expect(Object.keys(content.cultures)).toHaveLength(7);
  });

  it("표시 이름: 왕국과 던전 노드마다 문자열이 있다", () => {
    for (const k of content.kingdoms) expect(content.strings[`kingdom.${k.id}`]).toBeTruthy();
    for (const d of content.dungeons) expect(content.strings[`dungeon.${d.id}`]).toBeTruthy();
  });

  it("이름 조각: 왕국 문화마다 부대 접두어와 인물 음절이 있다", () => {
    for (const k of content.kingdoms) {
      for (const c of k.cultures) {
        expect(content.names.unitPrefixes[c]?.length).toBeGreaterThan(0);
        expect(content.names.person[c]).toBeDefined();
      }
    }
  });
});

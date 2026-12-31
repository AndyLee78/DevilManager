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

  it("지도 12국: 왕국끼리의 길만으로 모든 왕국에 닿고, 본거지와 바로 잇는 중견국은 메리단뿐이고 강국은 없다 (T50, T164)", () => {
    const size = new Map(content.kingdoms.map((k) => [k.id, k.size]));
    for (const e of content.map.edges) {
      expect(e.weeks).toBeGreaterThanOrEqual(1);
      expect(e.weeks).toBeLessThanOrEqual(3);
    }
    // 원정은 본거지나 영지와 바로 이어진 왕국에만 선포한다(10.3절). 던전을 거치지 않고 왕국을 하나씩
    // 점령해 나가면 모든 왕국에 닿아야 한다.
    const owned = new Set(["home"]);
    let grew = true;
    while (grew) {
      grew = false;
      for (const e of content.map.edges) {
        for (const [from, to] of [
          [e.a, e.b],
          [e.b, e.a],
        ] as const) {
          if (owned.has(from) && size.has(to) && !owned.has(to)) {
            owned.add(to);
            grew = true;
          }
        }
      }
    }
    expect(owned.size).toBe(content.kingdoms.length + 1);
    const homeNeighbors = content.map.edges
      .filter((e) => e.a === "home" || e.b === "home")
      .map((e) => (e.a === "home" ? e.b : e.a))
      .filter((id) => size.has(id));
    expect(homeNeighbors.filter((id) => size.get(id) !== "minor")).toEqual(["meridan"]);
    expect(size.get("meridan")).toBe("middle");
    // 보급로 던전은 노리는 왕국과 길 하나로 잇는다.
    for (const d of content.dungeons.filter((x) => x.kind === "supply")) {
      const t = d.targetKingdom!;
      expect(
        content.map.edges.some((e) => (e.a === d.id && e.b === t) || (e.a === t && e.b === d.id)),
        d.id,
      ).toBe(true);
    }
  });

  it("왕국: 12개(약소 5, 중견 4, 강국 3), 규모와 문화는 세계관-이름 4절 표대로 (T50)", () => {
    const table: Record<string, [string, string[]]> = {
      edel: ["minor", ["horse"]],
      bern: ["minor", ["knight"]],
      kron: ["minor", ["arcane", "merchant"]],
      rin: ["minor", ["knight", "mountain"]],
      sael: ["minor", ["sea"]],
      harmat: ["middle", ["mountain"]],
      meridan: ["middle", ["merchant"]],
      ostera: ["middle", ["theocracy"]],
      baien: ["middle", ["arcane", "sea"]],
      arden: ["major", ["knight", "theocracy"]],
      isparen: ["major", ["merchant", "sea"]],
      garnos: ["major", ["horse", "mountain"]],
    };
    expect(content.kingdoms.map((k) => k.id).sort()).toEqual(Object.keys(table).sort());
    // 생산과 성벽은 기획서 10.2절 규모표.
    const byScale = { minor: [60, 10], middle: [100, 20], major: [160, 30] } as const;
    for (const k of content.kingdoms) {
      expect([k.size, k.cultures], k.id).toEqual(table[k.id]);
      expect([k.production, k.wall], k.id).toEqual(byScale[k.size]);
    }
    expect(new Set(content.kingdoms.map((k) => k.seed)).size).toBe(content.kingdoms.length);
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

  it("던전: 보급로 던전은 크론·사엘·메리단을 노린다. 약소국 길은 능력 50~55, 메리단은 58~63 (T50)", () => {
    const supply = content.dungeons.filter((d) => d.kind === "supply");
    expect(supply.map((d) => d.targetKingdom)).toEqual(["kron", "sael", "meridan"]);
    for (const d of supply) {
      const [lo, hi] = d.targetKingdom === "meridan" ? [58, 63] : [50, 55];
      for (const u of d.army.units) {
        expect(u.ability, d.id).toBeGreaterThanOrEqual(lo);
        expect(u.ability, d.id).toBeLessThanOrEqual(hi);
      }
    }
  });

  it("문화: 기획서 10.2절 전술 성향표", () => {
    // 사선 좌·우는 모든 문화가 1(Q-037 답 C)
    const ob = { obliqueLeft: 1, obliqueRight: 1 };
    expect(content.cultures.knight).toEqual({ bulwark: 5, wedge: 3, wings: 2, ...ob });
    expect(content.cultures.horse).toEqual({ bulwark: 2, wedge: 2, wings: 6, ...ob });
    expect(content.cultures.arcane).toEqual({ bulwark: 2, wedge: 6, wings: 2, ...ob });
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

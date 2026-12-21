import { describe, expect, it } from "vitest";
import { loadContent } from "@content/load";
import type { KingdomDef } from "@content/schema";
import { generalAbility, unitAbility } from "@game/units";
import type { CellId } from "@engine/battle/types";
import { generateKingdom } from "@game/kingdomGen";
import { createNameBook } from "@game/names";
import { newGame } from "@game/newGame";
import { defaultLordPortrait } from "@game/portraits";
import type { FormationState, UnitState } from "@game/types";

/** 2단계 T14: 캠페인 콘텐츠와 게임 상태. */

const content = loadContent();
const { campaign, balance } = content;
const FIELD = balance.grid.fieldSize;

function expectValidFormation(formation: FormationState, units: readonly UnitState[]) {
  const ids = new Set(units.map((u) => u.id));
  const placed = Object.values(formation.cells);
  expect(placed).toHaveLength(FIELD);
  // 칸마다 다른 부대이고, 모두 이 군대의 부대다.
  expect(new Set(placed).size).toBe(FIELD);
  for (const id of placed) expect(ids.has(id!)).toBe(true);
  for (const cell of Object.keys(formation.cells)) expect(cell).toMatch(/^[FMB][1-7]$/);
  // 예비대는 출전 부대와 겹치지 않고 상한을 넘지 않는다.
  expect(formation.reserves.length).toBeLessThanOrEqual(balance.substitution.maxReserves);
  for (const id of formation.reserves) {
    expect(ids.has(id)).toBe(true);
    expect(placed).not.toContain(id);
  }
  expect(new Set(formation.reserves).size).toBe(formation.reserves.length);
}

describe("newGame (작업 지시서 T14)", () => {
  it("같은 시드면 JSON까지 같다", () => {
    for (const seed of [1, 42, 2026]) {
      expect(JSON.stringify(newGame(seed, content))).toBe(JSON.stringify(newGame(seed, content)));
    }
  });

  it("다른 시드면 플레이어 로스터가 달라진다", () => {
    const a = newGame(1, content).player;
    const b = newGame(2, content).player;
    expect(JSON.stringify(a)).not.toBe(JSON.stringify(b));
  });

  it("시작 상태: 공물, 시계, 결정 수, 시설 (기획서 9장, 4.1절)", () => {
    const s = newGame(7, content);
    expect(s.saveVersion).toBe(18);
    expect(s.tribute).toBe(campaign.start.tribute);
    expect(s.clock).toEqual({ year: campaign.start.year, season: 0, week: 0 });
    expect(s.decisionsLeft).toBe(campaign.season.decisions);
    expect(s.player.facilities).toEqual(campaign.start.facilities);
    expect(s.expeditions).toEqual([]);
    expect(s.intel).toEqual({});
    // 3단계 T27: 레벨 1, 경험 0, 잔불, 위협도 0, 영지 없음, 공사 없음. T37: 기본 출신은 잿불.
    expect(s.lord).toEqual({
      level: 1,
      xp: 0,
      rank: "ember",
      threat: 0,
      lineage: campaign.lineageDefault,
      freeScout: false,
      // T84: 고르지 않으면 시드로 정한 그 혈족의 얼굴.
      portraitId: defaultLordPortrait(s.seed, campaign.lineageDefault, content),
    });
    expect(s.territories).toEqual({});
    expect(s.construction).toBeNull();
    expect(s.rngState).toHaveLength(4);
    expect(Object.keys(s.dungeons).sort()).toEqual(content.dungeons.map((d) => d.id).sort());
  });

  // 출신이 더하는 부대(T37)는 맨 뒤에 붙는다. 그 검사는 tests/game/lineage.test.ts.
  it("시작 로스터: 방패대 4, 사제대 4, 궁대 3, 능력 40~46, 연대 15~25", () => {
    const base = Object.values(campaign.start.roster).reduce((a, n) => a + n, 0);
    for (let seed = 1; seed <= 50; seed += 1) {
      const { units: all, generals, formation } = newGame(seed, content).player;
      const units = all.slice(0, base);
      const counts: Record<string, number> = {};
      for (const u of units) counts[u.troop] = (counts[u.troop] ?? 0) + 1;
      expect(counts).toEqual(campaign.start.roster);
      for (const u of units) {
        const ability = unitAbility(u, content);
        expect(ability).toBeGreaterThanOrEqual(campaign.start.ability[0]);
        expect(ability).toBeLessThanOrEqual(campaign.start.ability[1]);
        expect(u.foundStat).toBe(ability);
        expect(u.cohesion).toBeGreaterThanOrEqual(campaign.start.cohesion[0]);
        expect(u.cohesion).toBeLessThanOrEqual(campaign.start.cohesion[1]);
        expect(u.drill).toBeNull();
        expect(u.aptitudeBonus).toEqual({});
      }
      // 시작 가신 2명: 능력 60~70, 자연 열은 전열과 후열 하나씩.
      expect(generals.map((g) => g.naturalRow)).toEqual(["F", "B"]);
      for (const g of generals) {
        const ability = generalAbility(g, content);
        expect(ability).toBeGreaterThanOrEqual(campaign.start.retainers.ability[0]);
        expect(ability).toBeLessThanOrEqual(campaign.start.retainers.ability[1]);
        expect(g).toMatchObject({
          age: campaign.generalStartAge,
          lead: ability,
          neg: ability,
          origin: "retainer",
          adaptWeeksLeft: 0,
          retired: false,
        });
      }
      expectValidFormation(formation, all);
    }
  });

  it("8능력은 주 능력 = 능력, 나머지 = 능력 × offStatMult로 펼친다", () => {
    const u = newGame(3, content).player.units[0]!;
    const mains = new Set(content.troops.find((t) => t.id === u.troop)!.mainStats);
    for (const [stat, value] of Object.entries(u.stats)) {
      const expected = mains.has(stat as never)
        ? u.foundStat
        : u.foundStat * balance.unit.offStatMult;
      expect(value, stat).toBeCloseTo(expected, 10);
    }
  });

  it("한 판 안에서 부대와 인물 이름이 겹치지 않는다", () => {
    for (let seed = 1; seed <= 20; seed += 1) {
      const s = newGame(seed, content);
      const armies = [s.player, ...Object.values(s.kingdoms)];
      const unitNames = armies.flatMap((a) => a.units.map((u) => u.name));
      const personNames = armies.flatMap((a) => a.generals.map((g) => g.name));
      const all = [...unitNames, ...personNames];
      expect(new Set(all).size).toBe(all.length);
      for (const n of all) expect(n.length).toBeGreaterThan(0);
    }
  });

  // 왕족 명부(T38)만 판마다 다르다.
  it("왕국은 게임 시드와 상관없이 kingdoms.json의 seed로 정해진다", () => {
    const strip = (seed: number) =>
      Object.values(newGame(seed, content).kingdoms).map((k) => {
        const c: Partial<typeof k> = { ...k };
        delete c.royals;
        delete c.royalSeq;
        return c;
      });
    expect(JSON.stringify(strip(1))).toBe(JSON.stringify(strip(999)));
    const royals = (seed: number) =>
      JSON.stringify(Object.values(newGame(seed, content).kingdoms).map((k) => k.royals));
    expect(royals(1)).not.toBe(royals(999));
  });
});

describe("왕국 생성 (기획서 10.2절 규모표)", () => {
  const minor = campaign.kingdomSizes.minor;

  it("시드 100개 × 왕국 12개(T50): 부대 수, 능력, 연대, 장군 수가 규모표 안이고 편성이 유효하다", () => {
    for (const def of content.kingdoms) {
      const size = campaign.kingdomSizes[def.size];
      for (let seed = 1; seed <= 100; seed += 1) {
        const k = generateKingdom({ ...def, seed } as KingdomDef, content, createNameBook());
        expect(k.units.length).toBeGreaterThanOrEqual(size.units[0]);
        expect(k.units.length).toBeLessThanOrEqual(size.units[1]);
        expect(k.generals.length).toBeGreaterThanOrEqual(size.generals[0]);
        expect(k.generals.length).toBeLessThanOrEqual(size.generals[1]);
        for (const u of k.units) {
          const ability = unitAbility(u, content);
          expect(ability).toBeGreaterThanOrEqual(size.ability[0]);
          expect(ability).toBeLessThanOrEqual(size.ability[1]);
          expect(u.cohesion).toBeGreaterThanOrEqual(size.cohesion[0]);
          expect(u.cohesion).toBeLessThanOrEqual(size.cohesion[1]);
        }
        // 장군마다 부대 하나에 붙는다.
        const hosts = k.units.filter((u) => u.generalId !== undefined).map((u) => u.generalId);
        expect(hosts.sort()).toEqual(k.generals.map((g) => g.id).sort());
        expectValidFormation(k.formation, k.units);
        // 편성 칸은 고른 전술의 11칸이다.
        const tacticCells = content.tactics[k.lastTactic].map((s) => s.cell).sort();
        expect(Object.keys(k.formation.cells).sort()).toEqual(tacticCells);
      }
    }
  });

  it("같은 seed면 같은 왕국이다", () => {
    const def = content.kingdoms[0]!;
    const a = generateKingdom(def, content, createNameBook());
    const b = generateKingdom(def, content, createNameBook());
    expect(JSON.stringify(a)).toBe(JSON.stringify(b));
  });

  it("근위대 1~2개는 능력과 연대 범위 상단에 있다", () => {
    const def = content.kingdoms[0]!;
    const topAbility =
      minor.ability[1] -
      (minor.ability[1] - minor.ability[0]) * campaign.kingdomSizes.guardTopShare;
    for (let seed = 1; seed <= 100; seed += 1) {
      const k = generateKingdom({ ...def, seed }, content, createNameBook());
      const strong = k.units.filter((u) => unitAbility(u, content) >= Math.ceil(topAbility));
      expect(strong.length).toBeGreaterThanOrEqual(minor.guards[0]);
    }
  });

  it("장군이 붙은 부대는 적성이 같으면 전열 중앙에 가까운 칸에 선다", () => {
    for (let seed = 1; seed <= 100; seed += 1) {
      const def = content.kingdoms[1]!;
      const k = generateKingdom({ ...def, seed }, content, createNameBook());
      const cellOf = new Map(Object.entries(k.formation.cells).map(([c, id]) => [id, c as CellId]));
      for (const u of k.units.filter((x) => x.generalId !== undefined)) {
        const cell = cellOf.get(u.id);
        if (cell === undefined) continue;
        const natural = content.troops.find((t) => t.id === u.troop)!.natural;
        if (natural === "F") expect(cell[0]).toBe("F");
      }
    }
  });
});

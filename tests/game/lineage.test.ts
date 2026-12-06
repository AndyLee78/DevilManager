import { describe, expect, it } from "vitest";
import { loadContent } from "@content/load";
import type { StatId } from "@engine/battle/types";
import { lineageDef, lordStats } from "@game/lineage";
import { newGame } from "@game/newGame";
import type { Result } from "@game/result";
import { applyDecision } from "@game/season";
import type { GameState, LineageId, RankId } from "@game/types";
import { unitAbility } from "@game/units";

/** 4단계 T37: 군주 출신. 기획서 5.1절(시작 보정), 16.2절(군주 능력). */

const content = loadContent();
const { campaign } = content;
const LINEAGES: readonly LineageId[] = ["ember", "ironhorn", "shadow", "windmane"];
const BASE = Object.values(campaign.start.roster).reduce((a, n) => a + n, 0);

function must(r: Result<GameState>): GameState {
  if (!r.ok) throw new Error(r.error);
  return r.state;
}

function counts(s: GameState): Record<string, number> {
  const c: Record<string, number> = {};
  for (const u of s.player.units) c[u.troop] = (c[u.troop] ?? 0) + 1;
  return c;
}

describe("출신 시작 보정 (작업 지시서 T37)", () => {
  it("기본 출신은 잿불이다", () => {
    expect(newGame(1, content).lord.lineage).toBe("ember");
    expect(JSON.stringify(newGame(1, content))).toBe(JSON.stringify(newGame(1, content, "ember")));
  });

  it("출신마다 시작 로스터와 시설이 표대로다", () => {
    const base = campaign.start.roster;
    for (let seed = 1; seed <= 20; seed += 1) {
      const ember = newGame(seed, content, "ember");
      expect(counts(ember)).toEqual({ ...base, archer: (base.archer ?? 0) + 1 });
      expect(ember.player.units.at(-1)).toMatchObject({ troop: "archer", cohesion: 30 });
      expect(ember.player.facilities).toEqual(campaign.start.facilities);

      const iron = newGame(seed, content, "ironhorn");
      expect(counts(iron)).toEqual(base);
      expect(iron.player.facilities).toEqual({
        ...campaign.start.facilities,
        barracks: campaign.start.facilities.barracks + 1,
      });

      const shadow = newGame(seed, content, "shadow");
      expect(counts(shadow)).toEqual(base);
      expect(shadow.player.facilities).toEqual(campaign.start.facilities);
      expect(shadow.lord.freeScout).toBe(true);

      const wind = newGame(seed, content, "windmane");
      expect(counts(wind)).toEqual({ ...base, cavalry: 1 });
      const cav = wind.player.units.at(-1)!;
      expect(cav.troop).toBe("cavalry");
      expect(cav.cohesion).toBeGreaterThanOrEqual(campaign.start.cohesion[0]);
      expect(cav.cohesion).toBeLessThanOrEqual(campaign.start.cohesion[1]);

      for (const s of [ember, iron, wind]) {
        expect(s.lord.freeScout).toBe(false);
      }
      for (const s of [ember, wind]) {
        const extra = s.player.units.at(-1)!;
        expect(extra.id).toBe(`p-u${BASE + 1}`);
        const ability = unitAbility(extra, content);
        expect(ability).toBeGreaterThanOrEqual(campaign.start.ability[0]);
        expect(ability).toBeLessThanOrEqual(campaign.start.ability[1]);
        // 더한 부대도 편성(출전 또는 예비대)에 들어간다.
        const placed = [...Object.values(s.player.formation.cells), ...s.player.formation.reserves];
        expect(placed).toContain(extra.id);
      }
    }
  });

  it("출신이 달라도 기본 로스터, 가신, 왕국, 난수 상태는 같다", () => {
    const a = newGame(9, content, "ember");
    for (const id of LINEAGES) {
      const b = newGame(9, content, id);
      expect(b.player.units.slice(0, BASE)).toEqual(a.player.units.slice(0, BASE));
      expect(b.player.generals).toEqual(a.player.generals);
      expect(b.kingdoms).toEqual(a.kingdoms);
      expect(b.rngState).toEqual(a.rngState);
      expect(b.lord.lineage).toBe(id);
    }
  });
});

describe("군주 능력 (기획서 16.2절)", () => {
  const mainsOf = (id: LineageId) =>
    new Set<StatId>(
      content.troops.find((t) => t.id === lineageDef(id, content).profileTroop)!.mainStats,
    );

  it("잿불은 후열, 철뿔은 전열, 그림자는 중열과 교섭, 바람갈기는 위협·속도·공격이 70이고 나머지는 55다", () => {
    const want: Record<LineageId, StatId[]> = {
      ember: ["atk", "crit", "spd"],
      ironhorn: ["hp", "def", "thr"],
      shadow: ["mind", "spd", "sup"],
      windmane: ["thr", "spd", "atk"],
    };
    for (const id of LINEAGES) {
      expect([...mainsOf(id)].sort()).toEqual([...want[id]].sort());
      const s = newGame(1, content, id);
      const l = lordStats(s, content);
      for (const [stat, v] of Object.entries(l.stats)) {
        expect(v, `${id} ${stat}`).toBe(want[id].includes(stat as StatId) ? 70 : 55);
      }
      expect(l.lead).toBe(55);
      expect(l.neg).toBe(id === "shadow" ? 70 : 55);
    }
  });

  it("등급 단계마다 3씩 더한다. 등급이 오르면 다시 계산된다", () => {
    const ranks: [RankId, number][] = [
      ["ember", 0],
      ["fiend", 3],
      ["demon", 6],
    ];
    for (const id of LINEAGES) {
      const s = newGame(2, content, id);
      const base = lordStats(s, content);
      for (const [rank, plus] of ranks) {
        const up = lordStats({ lord: { ...s.lord, rank } }, content);
        for (const [stat, v] of Object.entries(up.stats)) {
          expect(v).toBe(base.stats[stat as StatId] + plus);
        }
        expect(up.lead).toBe(base.lead + plus);
        expect(up.neg).toBe(base.neg + plus);
      }
    }
  });
});

describe("그림자: 첫 정찰 비용 없음", () => {
  it("첫 정찰만 공물을 쓰지 않고, 그 뒤로는 비용을 낸다", () => {
    const cost = campaign.intel.scout.cost;
    let s = newGame(4, content, "shadow");
    const t0 = s.tribute;
    s = must(applyDecision(s, { kind: "scout", kingdomId: "edel", mode: "scout" }, content));
    expect(s.tribute).toBe(t0);
    expect(s.lord.freeScout).toBe(false);
    s.decisionsLeft = campaign.season.decisions;
    s.pendingScouts = [];
    s = must(applyDecision(s, { kind: "scout", kingdomId: "bern", mode: "scout" }, content));
    expect(s.tribute).toBe(t0 - cost);
  });

  it("다른 출신은 첫 정찰도 비용을 낸다", () => {
    const s = newGame(4, content, "ember");
    const next = must(
      applyDecision(s, { kind: "scout", kingdomId: "edel", mode: "scout" }, content),
    );
    expect(next.tribute).toBe(s.tribute - campaign.intel.scout.cost);
  });

  it("공물이 없어도 무료 정찰은 보낼 수 있다", () => {
    const s = newGame(4, content, "shadow");
    s.tribute = 0;
    const next = must(
      applyDecision(s, { kind: "scout", kingdomId: "edel", mode: "scout" }, content),
    );
    expect(next.tribute).toBe(0);
    expect(next.pendingScouts).toHaveLength(1);
  });
});

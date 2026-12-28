import { describe, expect, it } from "vitest";
import { loadContent } from "@content/load";
import type { ArmyInput, Side, StatId, TroopId } from "@engine/battle/types";
import { startDefenseBattle } from "@game/coalition";
import { fieldUnits } from "@game/duelForecast";
import { advanceWeek, declareExpedition, startExpeditionBattle } from "@game/expedition";
import { buildCost } from "@game/facilities";
import { startHeroBattle } from "@game/heroes";
import { atRank } from "@game/levels";
import { unitValue } from "@game/market";
import { newGame } from "@game/newGame";
import { startPrologueBattle } from "@game/prologue";
import { relicEffect } from "@game/relics";
import type { Result } from "@game/result";
import { parseSave, serializeGame } from "@game/save";
import { applyDecision, endSeason } from "@game/season";
import type { CoalitionState, GameState, RankId, UnitState } from "@game/types";
import { startVanguardBattle } from "@game/vanguard";
import { startRebellionBattle } from "@game/vassal";
import { armedUnits, forgeCost, forgeGear, gearBonus, gearStep } from "@game/workshop";
import { heroInvading, heroSummer } from "../helpers/heroes";

/** T128: 공방과 병종 장비(기획서 9.1절, Q-079~Q-081, 데이터 명세 13.2.12). */

const content = loadContent();
const w = content.campaign.workshop;
const FOE = "bern";
const TROOPS = content.troops.map((t) => t.id);

function must<T>(r: Result<T>): T {
  if (!r.ok) throw new Error(r.error);
  return r.state;
}
function game(rank: RankId = "demon", tribute = 10_000): GameState {
  const s = atRank(newGame(3, content), rank, content);
  delete s.prologue;
  s.tribute = tribute;
  return s;
}
function withShop(s: GameState, gear: Partial<Record<TroopId, number>> = {}): GameState {
  const next = structuredClone(s);
  next.player.workshop = { gear: { ...gear } };
  return next;
}
const build = (s: GameState) => applyDecision(s, { kind: "build", facility: "workshop" }, content);
const error = (r: Result<GameState>) => (r.ok ? undefined : r.error);

it("병종마다 장비가 있고, 단의 문은 뒤로 갈수록 높다", () => {
  expect(Object.keys(w.gear).sort()).toEqual([...TROOPS].sort());
  const ranks = content.campaign.levels.ranks.map((r) => r.id);
  const gates = [w.rank, ...w.steps.map((s) => ranks.find((r) => r === s.rank)!)];
  const order = gates.map((r) => ranks.indexOf(r));
  expect(order).toEqual([...order].sort((a, b) => a - b));
});

describe("공방 짓기", () => {
  it("큰 결정 하나와 공물을 쓰고, 다음 계절에 빈 공방이 선다", () => {
    const s = game();
    const started = must(build(s));
    expect(started.decisionsLeft).toBe(s.decisionsLeft - 1);
    expect(started.tribute).toBe(s.tribute - w.cost);
    expect(started.player.workshop).toBeUndefined();
    const done = endSeason(started, content);
    expect(done.player.workshop).toEqual({ gear: {} });
    expect(done.construction).toBeNull();
    // 이미 섰으면 다시 짓지 못한다.
    expect(error(build(done))).toBe("facilityMax");
  });

  it("등급이 낮거나, 다른 공사 중이거나, 공물이 모자라면 짓지 못한다", () => {
    expect(error(build(game("fiend")))).toBe("workshopRank");
    expect(error(build(game("demon", w.cost - 1)))).toBe("notEnoughTribute");
    const busy = must(applyDecision(game(), { kind: "build", facility: "training" }, content));
    expect(error(build(busy))).toBe("constructionBusy");
  });

  it("시설 설계도 특전은 공방에 듣고 벼리기에는 듣지 않는다", () => {
    const s = withShop(game());
    s.council.perks = ["blueprint"];
    const bare = structuredClone(s);
    delete bare.player.workshop;
    expect(buildCost(bare, "workshop", content)).toBeLessThan(w.cost);
    const next = must(forgeGear(s, "archer", content));
    expect(s.tribute - next.tribute).toBe(w.steps[0]!.cost);
    expect(next.council.perks).toEqual(["blueprint"]);
  });
});

describe("벼리기", () => {
  it("공물만 쓰고 다음 계절 첫머리에 한 단 오른다. 입력은 바뀌지 않는다", () => {
    const s = withShop(game());
    const before = structuredClone(s);
    const started = must(forgeGear(s, "archer", content));
    expect(s).toEqual(before);
    expect(started.decisionsLeft).toBe(s.decisionsLeft);
    expect(started.tribute).toBe(s.tribute - w.steps[0]!.cost);
    expect(started.log.at(-1)).toEqual({
      when: s.clock,
      kind: "forge.gear",
      amount: -w.steps[0]!.cost,
    });
    expect(gearStep(started, "archer")).toBe(0);
    const done = endSeason(started, content);
    expect(done.player.workshop).toEqual({ gear: { archer: 1 } });
    expect(gearBonus(done, "archer", content)).toBe(w.gear.archer!.stat);
    // 한 번에 한 단이다. 계절이 더 지나도 저절로 오르지 않는다.
    expect(endSeason(done, content).player.workshop).toEqual({ gear: { archer: 1 } });
  });

  it("겨울에 시작하면 다음 해 봄에 끝난다", () => {
    const s = withShop(game());
    s.clock.season = 3;
    const started = must(forgeGear(s, "shield", content));
    expect(started.player.workshop!.forging!.doneAt).toEqual({
      year: s.clock.year + 1,
      season: 0,
      week: 0,
    });
    expect(gearStep(endSeason(started, content), "shield")).toBe(1);
  });

  it("벼리지 못하는 까닭을 가른다", () => {
    const forge = (s: GameState, t: TroopId = "archer") => error(forgeGear(s, t, content));
    expect(forge(game())).toBe("noWorkshop");
    expect(forge(withShop(game()), "dragon" as TroopId)).toBe("unknownTroop");
    const busy = must(forgeGear(withShop(game()), "archer", content));
    expect(forge(busy, "shield")).toBe("forgeBusy");
    expect(forge(withShop(game("overlord"), { archer: w.steps.length }))).toBe("gearMax");
    expect(forge(withShop(game("demon", 99)))).toBe("notEnoughTribute");
    for (const [i, step] of w.steps.entries()) {
      const ranks = content.campaign.levels.ranks.map((r) => r.id);
      const below = ranks[ranks.indexOf(step.rank) - 1]!;
      expect(forge(withShop(game(below), { archer: i }))).toBe("gearRank");
      expect(forge(withShop(game(step.rank), { archer: i }))).toBeUndefined();
    }
  });

  it("값은 단과 병종을 따르고, 끝 단에서는 없다", () => {
    for (const t of TROOPS) {
      w.steps.forEach((step, i) => {
        expect(forgeCost(withShop(game(), { [t]: i }), t, content)).toBe(
          step.cost * w.gear[t]!.costMult,
        );
      });
      expect(forgeCost(withShop(game(), { [t]: w.steps.length }), t, content)).toBeUndefined();
    }
  });
});

describe("부대에 듣는다", () => {
  const FULL: Partial<Record<TroopId, number>> = { shield: 1, priest: 2, archer: 3, cavalry: 1 };
  const plusOf = (t: TroopId) => FULL[t]! * w.gear[t]!.stat;
  const mains = (t: TroopId) => content.troops.find((x) => x.id === t)!.mainStats;

  it("주 능력에만 더하고, 저장된 능력과 상한과 값은 그대로다", () => {
    const s = withShop(game(), FULL);
    const before = structuredClone(s);
    const armed = armedUnits(s, content);
    expect(s).toEqual(before);
    armed.forEach((u, i) => {
      const raw = s.player.units[i]!;
      for (const [k, v] of Object.entries(u.stats)) {
        const main = (mains(u.troop) as readonly string[]).includes(k);
        const plus = main ? plusOf(u.troop) : 0;
        expect(v - raw.stats[k as StatId]).toBeCloseTo(plus);
      }
      expect({ ...u, stats: raw.stats }).toEqual(raw);
    });
    expect(unitValue(s.player.units[0]!, content)).toBe(
      unitValue(game().player.units[0]!, content),
    );
  });

  it("장비가 없으면 부대 목록을 그대로 돌려준다", () => {
    const s = game();
    expect(armedUnits(s, content)).toBe(s.player.units);
    expect(armedUnits(withShop(s), content)).toEqual(s.player.units);
  });

  function sent(
    target: { kind: "kingdom" | "dungeon"; id: string },
    rank: RankId = "demon",
  ): GameState {
    const s0 = game(rank);
    const f = s0.player.formation;
    let s = must(
      declareExpedition(s0, target, Object.values(f.cells) as string[], f.reserves, content),
    );
    while (s.expeditions[0]!.phase !== "battle") s = must(advanceWeek(s, "continue", content));
    return s;
  }
  function siege(): GameState {
    const s = sent({ kind: "kingdom", id: FOE });
    const e = s.expeditions[0]!;
    e.phase = "siege";
    e.siege = { playerOut: [], kingdomOut: [] } as unknown as NonNullable<typeof e.siege>;
    return s;
  }
  function invaded(): GameState {
    const s = game();
    const [target, member] = Object.keys(s.kingdoms) as [string, string];
    s.territories[target] = {
      kingdomId: target,
      status: "ruined",
      since: { ...s.clock },
      garrison: [],
    };
    s.clock.season = 3;
    s.coalition = {
      members: [member],
      target,
      phase: "invading",
      declaredAt: { ...s.clock },
      tactic: "bulwark",
    } as CoalitionState;
    return s;
  }
  function rebelled(): GameState {
    const s = game();
    s.territories[FOE] = {
      kingdomId: FOE,
      status: "vassal",
      since: { ...s.clock },
      garrison: ["p-u1", "p-u2"],
      unrest: 90,
      tax: content.campaign.conquest.vassalTax,
    };
    s.rebellions = [
      { kingdomId: FOE, formation: { cells: { F3: "p-u1", F4: "p-u2" }, reserves: [] } },
    ];
    return s;
  }
  function visited(): GameState {
    const s = game();
    s.vanguard = { attempts: 0 };
    return s;
  }

  const battles: [
    string,
    () => GameState,
    (s: GameState) => { input: { a: ArmyInput; b: ArmyInput } },
    Side,
  ][] = [
    [
      "야전",
      () => sent({ kind: "kingdom", id: FOE }),
      (s) => startExpeditionBattle(s, content),
      "a",
    ],
    ["공성", siege, (s) => startExpeditionBattle(s, content), "b"],
    [
      "던전",
      // 변방 던전은 잔불일 때만 열린다.
      () => sent({ kind: "dungeon", id: "ruinedWatch" }, "ember"),
      (s) => startExpeditionBattle(s, content),
      "a",
    ],
    ["연합군", invaded, (s) => startDefenseBattle(s, content), "a"],
    ["용사", () => heroInvading(heroSummer("declared")), (s) => startHeroBattle(s, content), "a"],
    ["반란", rebelled, (s) => startRebellionBattle(s, content), "a"],
    ["선발대", visited, (s) => startVanguardBattle(s, content), "a"],
    ["탈환전", () => newGame(3, content), (s) => startPrologueBattle(s, content), "a"],
  ];

  it.each(battles)("%s: 우리 부대와 예비대에만 한 번 더한다", (_, make, start, side) => {
    const bare = make();
    const plain = start(bare).input;
    const armed = start(withShop(bare, FULL)).input;
    const foe = side === "a" ? "b" : "a";
    expect(armed[foe]).toEqual(plain[foe]);
    const list = (a: ArmyInput) => [...a.units, ...(a.reserves ?? [])];
    const ours = list(armed[side]);
    expect(ours.length).toBeGreaterThan(0);
    list(plain[side]).forEach((u, i) => {
      const plus = plusOf(u.troop);
      for (const m of mains(u.troop)) {
        expect(ours[i]!.stats![m]! - u.stats![m]!).toBeCloseTo(plus);
      }
      expect(ours[i]!.ability - u.ability).toBeCloseTo(plus);
      expect(ours[i]!.general).toEqual(u.general);
    });
  });

  it.each(battles)("%s: 유물(T131)은 지닌 부대에만 한 번 실린다", (name, make, start, side) => {
    const list = (x: ArmyInput) => [...x.units, ...(x.reserves ?? [])];
    const bare = make();
    const plain = start(bare).input;
    const { id } = list(plain[side])[0]!;
    const held = structuredClone(bare);
    held.player.relics = ["B"];
    held.player.units.find((u) => u.id === id)!.relic = "B";
    const got = start(held).input;
    const foe = side === "a" ? "b" : "a";
    expect(got[foe]).toEqual(plain[foe]);
    const effect = relicEffect("B", content) as { morale: number };
    // 탈환전은 유물을 얻기 전의 전투라 싣지 않는다.
    const plus = name === "탈환전" ? 0 : effect.morale;
    list(plain[side]).forEach((u, i) => {
      const now = list(got[side])[i]!;
      if (u.id !== id || plus === 0) expect(now).toEqual(u);
      else expect(now).toEqual({ ...u, rankBonus: (u.rankBonus ?? 0) + plus });
    });
  });

  it("결투 예상과 추천 배치가 보는 부대도 전투에 드는 부대와 같다", () => {
    const s = withShop(sent({ kind: "kingdom", id: FOE }), FULL);
    const session = startExpeditionBattle(s, content);
    const seen = fieldUnits(s, s.expeditions[0]!.formation.cells, content);
    const sent11 = new Map(session.input.a.units.map((u) => [u.id, u]));
    const bare = new Map(
      fieldUnits(
        sent({ kind: "kingdom", id: FOE }),
        s.expeditions[0]!.formation.cells,
        content,
      ).map((u) => [u.id, u]),
    );
    expect(seen).toHaveLength(sent11.size);
    for (const u of seen) {
      const m = mains(u.troop)[0]!;
      const raw = s.player.units.find((x: UnitState) => x.id === u.id)!;
      const input = sent11.get(u.id)!;
      expect(input.stats![m]!).toBeGreaterThan(raw.stats[m]);
      if (input.general === undefined) {
        expect(u.eff[m] / bare.get(u.id)!.eff[m]).toBeCloseTo(input.stats![m]! / raw.stats[m]);
      } else {
        expect(u.eff[m]).toBeGreaterThan(bare.get(u.id)!.eff[m]);
      }
    }
  });
});

describe("저장", () => {
  it("벼리는 중인 공방이 저장을 오가도 이어진다", () => {
    const s = must(forgeGear(withShop(game(), { shield: 1 }), "archer", content));
    const back = parseSave(serializeGame(s), content);
    if (!back.ok) throw new Error(back.error);
    expect(back.state.player.workshop).toEqual(s.player.workshop);
    expect(endSeason(back.state, content).player.workshop).toEqual({
      gear: { shield: 1, archer: 1 },
    });
  });
});

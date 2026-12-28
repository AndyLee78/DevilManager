import { describe, expect, it } from "vitest";
import { loadContent } from "@content/load";
import { isFinished, stepRound, finishBattle } from "@engine/battle/simulate";
import type { ArmyInput, BattleResult, PowerId, PowerUse, Side } from "@engine/battle/types";
import { resolveDefense, startDefenseBattle } from "@game/coalition";
import { judgeCouncil } from "@game/council";
import {
  advanceWeek,
  declareExpedition,
  resolveExpeditionBattle,
  startExpeditionBattle,
} from "@game/expedition";
import { resolveHeroes, startHeroBattle, turnHeroes } from "@game/heroes";
import { atRank, rankUnlocks } from "@game/levels";
import { newGame } from "@game/newGame";
import {
  loadedPowers,
  powersSealedUntil,
  powerSlots,
  powerUses,
  sealPowers,
  setPowers,
  settlePowers,
  unlockedPowers,
  withPowers,
} from "@game/powers";
import { openReport } from "@game/intel";
import { deployView } from "@game/deployView";
import { deceivableCells } from "@game/duelForecast";
import { createRng } from "@engine/rng";
import { startPrologueBattle } from "@game/prologue";
import type { Result } from "@game/result";
import { parseSave, serializeGame } from "@game/save";
import type { CoalitionState, GameState, RankId } from "@game/types";
import { resolveRebellion, startRebellionBattle } from "@game/vassal";

/** T121: 권능의 규칙(기획서 5.2절, 데이터 명세 13.2.7). */

const content = loadContent();
const rule = content.campaign.powers;
const ALL: PowerId[] = ["dreadCry", "bloodPact", "shadowVeil", "dominion"];

function must<T>(r: Result<T>): T {
  if (!r.ok) throw new Error(r.error);
  return r.state;
}
function game(rank: RankId): GameState {
  const s = atRank(newGame(3, content), rank, content);
  delete s.prologue;
  return s;
}
function result(winner: Side, powersUsed: PowerUse[] = [], over: Partial<BattleResult> = {}) {
  return {
    winner,
    reason: "frontLanes",
    endRound: 8,
    duels: [],
    survivors: { a: 6, b: 6 },
    fallenGenerals: [],
    outUnits: { a: [], b: [] },
    fielded: { a: [], b: [] },
    stood: { a: [], b: [] },
    events: [],
    ...(powersUsed.length === 0 ? {} : { powersUsed }),
    ...over,
  } satisfies BattleResult;
}
const cry = (side: Side = "a"): PowerUse => ({ side, power: "dreadCry", lane: 4, round: 1 });
const reign: PowerUse = { side: "a", power: "dominion", round: 2 };

function atBattle(s: GameState, target: { kind: "kingdom" | "dungeon"; id: string }): GameState {
  const f = s.player.formation;
  let next = must(
    declareExpedition(s, target, Object.values(f.cells) as string[], f.reserves, content),
  );
  while (next.expeditions[0]!.phase !== "battle") {
    next = must(advanceWeek(next, "continue", content));
  }
  return next;
}
function heroesHere(s: GameState): GameState {
  const party = content.campaign.heroRaid.parties[0]!;
  s.clock = { ...s.clock, season: 2, week: 0 };
  s.heroRaid = { party: party.id, phase: "invading", cells: { F4: party.members[0]!.id } };
  return s;
}
function leagueHere(s: GameState): GameState {
  s.territories.kron = {
    kingdomId: "kron",
    status: "vassal",
    since: { ...s.clock },
    garrison: [],
    unrest: 0,
    tax: 0.5,
  };
  s.coalition = {
    members: ["bern", "edel"],
    target: "kron",
    phase: "invading",
    declaredAt: { ...s.clock },
    tactic: "bulwark" as CoalitionState["tactic"],
  };
  return s;
}
function rebelsHere(s: GameState): GameState {
  s.territories.edel = {
    kingdomId: "edel",
    status: "vassal",
    since: { ...s.clock },
    garrison: [s.player.units[0]!.id],
    unrest: 80,
    tax: 0.5,
  };
  s.rebellions = [
    {
      kingdomId: "edel",
      formation: { cells: { F4: s.player.units[0]!.id }, reserves: [] },
    },
  ] as GameState["rebellions"];
  return s;
}

describe("열림, 장전, 횟수", () => {
  it("흉마귀부터 등급마다 하나씩 열리고(대악마는 출신 권능) 마왕은 두 번 쓴다", () => {
    const table = (["ember", "fiend", "demon", "archdemon", "greatDemon", "overlord"] as const).map(
      (r) => {
        const s = game(r);
        return [unlockedPowers(s, content).length, powerSlots(s, content), powerUses(s, content)];
      },
    );
    expect(table).toEqual([
      [0, 0, 0],
      [1, 1, 1],
      [2, 2, 1],
      [3, 2, 1],
      [4, 2, 1],
      [5, 2, 2],
    ]);
  });

  it.each([
    ["ember", "fireRain"],
    ["ironhorn", "ironWall"],
    ["shadow", "deception"],
    ["windmane", "gale"],
  ] as const)("%s 출신은 대악마에서 제 권능 %s만 더 열린다(T126)", (lineage, own) => {
    const at = (rank: RankId) => {
      const s = game(rank);
      s.lord.lineage = lineage;
      return s;
    };
    const common = ALL.slice(0, 3);
    expect(unlockedPowers(at("archdemon"), content)).toEqual(common);
    expect(unlockedPowers(at("greatDemon"), content)).toEqual([...common, own]);
    expect(unlockedPowers(at("overlord"), content)).toEqual([...common, own, "dominion"]);
    const picked = must(setPowers(at("greatDemon"), [own, "dreadCry"], content));
    expect(loadedPowers(must(parseSave(serializeGame(picked), content)), content)).toEqual([
      own,
      "dreadCry",
    ]);
    for (const other of ["fireRain", "ironWall", "deception", "gale"] as const) {
      const r = setPowers(at("overlord"), [other, "dreadCry"], content);
      expect(r.ok ? "" : r.error).toBe(other === own ? "" : "powerLocked");
    }
    const news = rankUnlocks("archdemon", "overlord", lineage, content);
    expect(news.flatMap((u) => (u.kind === "power" ? [u.power] : []))).toEqual([own, "dominion"]);
  });

  it("고르지 않으면 먼저 열린 것부터, 고르면 그대로 남고 저장된다", () => {
    const s = game("overlord");
    expect(loadedPowers(s, content)).toEqual(["dreadCry", "bloodPact"]);
    const picked = must(setPowers(s, ["dominion", "shadowVeil"], content));
    expect(s.lord.powers).toBeUndefined();
    expect(loadedPowers(picked, content)).toEqual(["dominion", "shadowVeil"]);
    const back = must(parseSave(serializeGame(picked), content));
    expect(loadedPowers(back, content)).toEqual(["dominion", "shadowVeil"]);
  });

  it("새 권능이 열려 칸이 늘면 고른 것 뒤에 채운다", () => {
    const s = must(setPowers(game("fiend"), ["dreadCry"], content));
    expect(loadedPowers(atRank(s, "demon", content), content)).toEqual(["dreadCry", "bloodPact"]);
  });

  it("잠긴 권능, 겹친 권능, 모자라거나 넘치는 장전은 거절한다", () => {
    const s = game("archdemon");
    const error = (p: PowerId[]) => {
      const r = setPowers(s, p, content);
      return r.ok ? "" : r.error;
    };
    expect(error(["dominion", "dreadCry"])).toBe("powerLocked");
    expect(error(["dreadCry", "dreadCry"])).toBe("badPowers");
    expect(error(["dreadCry"])).toBe("badPowers");
    expect(error(["dreadCry", "bloodPact", "shadowVeil"])).toBe("badPowers");
  });
});

describe("전투에 싣기", () => {
  const demon = (): GameState => game("demon");
  const starts: [string, () => ArmyInput | undefined, () => ArmyInput | undefined][] = [
    [
      "야전",
      () =>
        startExpeditionBattle(atBattle(demon(), { kind: "kingdom", id: "edel" }), content).input.a,
      () => {
        const s = atBattle(demon(), { kind: "kingdom", id: "edel" });
        sealPowers(s, content);
        return startExpeditionBattle(s, content).input.a;
      },
    ],
    [
      "공성(플레이어가 b)",
      () => {
        const s = atBattle(demon(), { kind: "kingdom", id: "edel" });
        s.expeditions[0]!.phase = "siege";
        expect(startExpeditionBattle(s, content).input.a.powers).toBeUndefined();
        return startExpeditionBattle(s, content).input.b;
      },
      () => {
        const s = atBattle(demon(), { kind: "kingdom", id: "edel" });
        s.expeditions[0]!.phase = "siege";
        sealPowers(s, content);
        return startExpeditionBattle(s, content).input.b;
      },
    ],
    [
      "연합군",
      () => startDefenseBattle(leagueHere(demon()), content).input.a,
      () => {
        const s = leagueHere(demon());
        sealPowers(s, content);
        return startDefenseBattle(s, content).input.a;
      },
    ],
    [
      "용사",
      () => startHeroBattle(heroesHere(demon()), content).input.a,
      () => {
        const s = heroesHere(demon());
        sealPowers(s, content);
        return startHeroBattle(s, content).input.a;
      },
    ],
    [
      "주둔 전투",
      () => startRebellionBattle(rebelsHere(demon()), content).input.a,
      () => {
        const s = rebelsHere(demon());
        sealPowers(s, content);
        return startRebellionBattle(s, content).input.a;
      },
    ],
  ];
  it.each(starts)("%s: 장전이 실리고, 봉인 중이면 실리지 않는다", (_name, open, sealed) => {
    expect(open()!.powers).toEqual({ loaded: ["dreadCry", "bloodPact"], uses: 1 });
    expect(sealed()!.powers).toBeUndefined();
  });

  it("던전에서도 쓰고, 잔불에게는 어느 전투에도 실리지 않는다", () => {
    const remnant = game("demon");
    const id = Object.keys(remnant.dungeons).find(
      (d) => content.dungeons.find((x) => x.id === d)?.kind === "supply",
    )!;
    const s = atBattle(remnant, { kind: "dungeon", id });
    expect(startExpeditionBattle(s, content).input.a.powers?.uses).toBe(1);
    const ember = atBattle(game("ember"), { kind: "dungeon", id: "ruinedWatch" });
    expect(startExpeditionBattle(ember, content).input.a.powers).toBeUndefined();
    expect(startPrologueBattle(newGame(3, content), content).input.a.powers).toBeUndefined();
    const army: ArmyInput = { units: [] };
    expect(withPowers(army, game("ember"), content)).toBe(army);
  });

  it("쓴 권능이 엔진의 결과를 거쳐 전투 뒤의 값으로 이어진다", () => {
    const s = atBattle(game("demon"), { kind: "kingdom", id: "edel" });
    const session = startExpeditionBattle(s, content);
    stepRound(session, { powers: [{ side: "a", power: "dreadCry", lane: 4 }] });
    while (!isFinished(session)) stepRound(session);
    const r = finishBattle(session);
    expect(r.powersUsed).toHaveLength(1);
    const without = { ...r };
    delete without.powersUsed;
    const threat = (x: BattleResult) => must(resolveExpeditionBattle(s, x, content)).lord.threat;
    expect(threat(r) - threat(without)).toBe(r.winner === "a" ? rule.threat : 0);
  });
});

describe("기만을 싣기(T126)", () => {
  const shadow = (): GameState => {
    const s = atBattle(game("greatDemon"), { kind: "kingdom", id: "edel" });
    s.lord.lineage = "shadow";
    s.lord.powers = ["deception", "dreadCry"];
    return s;
  };
  const overlap = (s: GameState) => startExpeditionBattle(s, content).duels[0]!.cell;

  it("고른 칸이 실려 결투 하나를 지우고, 이기면 소문도 난다", () => {
    const s = shadow();
    const cell = overlap(s);
    const session = startExpeditionBattle(s, content, { deceive: cell });
    expect(session.input.a.powers).toEqual({
      loaded: ["deception", "dreadCry"],
      uses: 1,
      deceive: cell,
    });
    expect(session.powersUsed).toEqual([{ side: "a", power: "deception", cell, round: 0 }]);
    const won = result("a", session.powersUsed);
    const threat = (r: BattleResult) => must(resolveExpeditionBattle(s, r, content)).lord.threat;
    expect(threat(won) - threat(result("a"))).toBe(rule.threat);
  });

  it("장전하지 않았거나 봉인 중이면 실리지 않는다", () => {
    const s = shadow();
    const cell = overlap(s);
    s.lord.powers = ["dreadCry", "bloodPact"];
    expect(startExpeditionBattle(s, content, { deceive: cell }).input.a.powers).not.toHaveProperty(
      "deceive",
    );
    s.lord.powers = ["deception", "dreadCry"];
    sealPowers(s, content);
    expect(startExpeditionBattle(s, content, { deceive: cell }).input.a.powers).toBeUndefined();
  });

  it("적의 칸을 알아야 고를 수 있다: 등급 3부터, 겹친 칸만", () => {
    const s = shadow();
    const k = s.kingdoms.edel!;
    const cellsAt = (level: 1 | 2 | 3 | 4) => {
      const at = structuredClone(s);
      openReport(at, "edel", level, content, createRng(1));
      const view = deployView(at, content)!;
      return deceivableCells(at, view, view.formation.cells, content);
    };
    expect(cellsAt(1)).toEqual([]);
    expect(cellsAt(2)).toEqual([]);
    const ours = Object.keys(s.expeditions[0]!.formation.cells);
    const both = ours.filter((c) => c in k.formation.cells).sort();
    expect(both.length).toBeGreaterThan(0);
    for (const level of [3, 4] as const) expect([...cellsAt(level)].sort()).toEqual(both);
    s.lord.powers = ["dreadCry", "bloodPact"];
    expect(cellsAt(4)).toEqual([]);
  });
});

describe("전투 뒤의 값", () => {
  it("이긴 전투에서 썼으면 몇 번을 썼든 위협도 +1, 지거나 쓰지 않았으면 그대로", () => {
    const after = (r: BattleResult, dungeon = false, side: Side = "a") => {
      const s = game("overlord");
      s.lord.threat = 10;
      settlePowers(s, r, { side, dungeon }, content);
      return s.lord.threat;
    };
    expect(after(result("a", [cry()]))).toBe(10 + rule.threat);
    expect(after(result("a", [cry(), reign]))).toBe(10 + rule.threat);
    expect(after(result("b", [cry()]))).toBe(10);
    expect(after(result("a"))).toBe(10);
    // 던전에는 소문을 낼 사람이 없다(Q-069).
    expect(after(result("a", [cry()]), true)).toBe(10);
    // 공성에서는 플레이어가 b다. 상대가 쓴 것은 세지 않는다.
    expect(after(result("b", [cry("b")]), false, "b")).toBe(10 + rule.threat);
    expect(after(result("b", [cry("a")]), false, "b")).toBe(10);
  });

  it("다섯 전투에서 이기면 모두 위협도가 1 오르고, 던전에서는 오르지 않는다", () => {
    const gap = (s: GameState, resolve: (r: BattleResult) => Result<GameState>, side: Side = "a") =>
      must(resolve(result(side, [cry(side)]))).lord.threat -
      must(resolve(result(side))).lord.threat;
    const field = atBattle(game("demon"), { kind: "kingdom", id: "edel" });
    expect(gap(field, (r) => resolveExpeditionBattle(field, r, content))).toBe(1);
    const siege = structuredClone(field);
    siege.expeditions[0]!.phase = "siege";
    expect(gap(siege, (r) => resolveExpeditionBattle(siege, r, content), "b")).toBe(1);
    const league = leagueHere(game("demon"));
    expect(gap(league, (r) => resolveDefense(league, r, content))).toBe(1);
    const heroes = heroesHere(game("demon"));
    heroes.lord.threat = 70;
    expect(gap(heroes, (r) => resolveHeroes(heroes, r, content))).toBe(1);
    const rebels = rebelsHere(game("demon"));
    expect(gap(rebels, (r) => resolveRebellion(rebels, r, content))).toBe(1);
    const dungeon = atBattle(game("ember"), { kind: "dungeon", id: "ruinedWatch" });
    expect(gap(dungeon, (r) => resolveExpeditionBattle(dungeon, r, content))).toBe(0);
  });

  it("핏빛 계약을 받은 부대만 승패와 따로 연대 −3, 0 아래로는 안 간다", () => {
    const s = atBattle(game("demon"), { kind: "kingdom", id: "edel" });
    const [one, two] = s.expeditions[0]!.units as [string, string];
    const pact: PowerUse = { side: "a", power: "bloodPact", unitId: one, round: 2 };
    const coh = (r: BattleResult, id: string) =>
      must(resolveExpeditionBattle(s, r, content)).player.units.find((u) => u.id === id)!.cohesion;
    for (const winner of ["a", "b"] as const) {
      expect(coh(result(winner, [pact]), one)).toBe(coh(result(winner), one) + rule.bloodPactCoh);
      expect(coh(result(winner, [pact]), two)).toBe(coh(result(winner), two));
    }
    s.player.units.find((u) => u.id === one)!.cohesion = 1;
    settlePowers(s, result("b", [pact]), { side: "a" }, content);
    expect(s.player.units.find((u) => u.id === one)!.cohesion).toBe(0);
  });
});

describe("봉인", () => {
  it("용사에게 지면 네 계절 동안 봉인되고, 그 뒤 풀린다", () => {
    const s = heroesHere(game("demon"));
    const lost = must(resolveHeroes(s, result("b"), content));
    expect(powersSealedUntil(lost)).toEqual({ year: s.clock.year + 1, season: 2, week: 0 });
    expect(must(parseSave(serializeGame(lost), content)).lord).toEqual(lost.lord);
    const at = (year: number, season: 0 | 1 | 2 | 3) => {
      const x = structuredClone(lost);
      x.clock = { year, season, week: 0 };
      return withPowers({ units: [] }, x, content).powers !== undefined;
    };
    const y = s.clock.year;
    expect([at(y, 2), at(y, 3), at(y + 1, 0), at(y + 1, 1), at(y + 1, 2)]).toEqual([
      false,
      false,
      false,
      false,
      true,
    ]);
    // 장전은 봉인 중에도 고를 수 있고, 풀리면 그대로 쓴다.
    expect(loadedPowers(lost, content)).toEqual(["dreadCry", "bloodPact"]);
  });

  it("격퇴하면 봉인되지 않고, 막을 부대가 없어 싸우지 않고 져도 봉인된다", () => {
    const s = heroesHere(game("demon"));
    expect(powersSealedUntil(must(resolveHeroes(s, result("a"), content)))).toBeUndefined();
    s.heroRaid!.phase = "declared";
    s.player.units = [];
    turnHeroes(s, content);
    expect(s.heroRaid).toBeUndefined();
    expect(powersSealedUntil(s)).toBeDefined();
  });

  it("봉인 중에 또 지면 새로 네 계절을 센다", () => {
    const s = game("demon");
    s.clock = { year: 5, season: 2, week: 0 };
    sealPowers(s, content);
    s.clock = { year: 6, season: 1, week: 0 };
    sealPowers(s, content);
    expect(powersSealedUntil(s)).toEqual({ year: 7, season: 1, week: 0 });
  });
});

describe("평의회 특전 「권능 한 번 더」", () => {
  const withPerk = (rank: RankId) => {
    const s = game(rank);
    s.council.perks = ["extraPower"];
    return s;
  };

  it("장전 한 칸과 횟수 하나가 늘고, 열린 권능의 수를 넘지 않는다(Q-070)", () => {
    const of = (r: RankId) => [powerSlots(withPerk(r), content), powerUses(withPerk(r), content)];
    expect([of("fiend"), of("demon"), of("archdemon"), of("overlord")]).toEqual([
      [1, 1],
      [2, 2],
      [3, 2],
      [3, 3],
    ]);
  });

  it("늘어난 횟수까지 썼을 때만 사라지고, 고른 장전은 앞의 둘이 남는다", () => {
    const s = withPerk("archdemon");
    const picked = must(setPowers(s, ["shadowVeil", "bloodPact", "dreadCry"], content));
    settlePowers(picked, result("b", [cry()]), { side: "a" }, content);
    expect(picked.council.perks).toEqual(["extraPower"]);
    const pact: PowerUse = { side: "a", power: "bloodPact", unitId: "none", round: 3 };
    settlePowers(picked, result("b", [cry(), pact]), { side: "a" }, content);
    expect(picked.council.perks).toEqual([]);
    expect(loadedPowers(picked, content)).toEqual(["shadowVeil", "bloodPact"]);
  });

  it("더 쓸 권능이 열리기 전에는 나오지 않고, 그 뒤에는 나온다", () => {
    const seen = (rank: RankId) => {
      const got = new Set<string>();
      for (let year = 1; year <= 60; year += 1) {
        const s = game(rank);
        s.clock = { year, season: 3, week: 0 };
        s.tribute = content.campaign.council.goals.treasury;
        s.council.annual = [{ id: "treasury", base: {} }];
        const after = structuredClone(s);
        judgeCouncil(s, after, content);
        for (const p of after.council.perks) got.add(p);
      }
      return [...got].sort();
    };
    expect(seen("fiend")).toEqual(["blueprint", "rareListing"]);
    expect(seen("demon")).toEqual(["blueprint", "extraPower", "rareListing"]);
  });
});

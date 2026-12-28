import { describe, expect, it } from "vitest";
import { loadContent } from "@content/load";
import type { TraditionId } from "@content/schema";
import { finishBattle, isFinished, stepRound } from "@engine/battle/simulate";
import type { ArmyInput, BattleResult, Side } from "@engine/battle/types";
import { assignGeneral } from "@game/barracks";
import { chronicleUnitNo } from "@game/chronicle";
import { resolveDefense, startDefenseBattle } from "@game/coalition";
import {
  advanceWeek,
  applyAftermath,
  declareExpedition,
  resolveExpeditionBattle,
  startExpeditionBattle,
} from "@game/expedition";
import { foundUnit } from "@game/facilities";
import { applyGeneralDeaths } from "@game/generals";
import { resolveHeroes, startHeroBattle } from "@game/heroes";
import { atRank } from "@game/levels";
import { sellUnit } from "@game/market";
import { newGame } from "@game/newGame";
import type { Result } from "@game/result";
import { parseSave, serializeGame } from "@game/save";
import { endSeason } from "@game/season";
import {
  awakeTraditions,
  earnTraditions,
  springTraditions,
  traditionEffects,
  withTraditions,
} from "@game/traditions";
import type { CoalitionState, GameState, UnitState, UnitTradition } from "@game/types";
import { resolveRebellion, startRebellionBattle } from "@game/vassal";
import { heroInvading, heroSummer } from "../helpers/heroes";

/** T124: 부대 전통(기획서 7.3절, Q-067·Q-068, 데이터 명세 13.2.9). */

const content = loadContent();
const k = content.campaign.traditions;
const FOE = "bern";

function must<T>(r: Result<T>): T {
  if (!r.ok) throw new Error(r.error);
  return r.state;
}
function game(): GameState {
  const s = atRank(newGame(3, content), "demon", content);
  delete s.prologue;
  return s;
}
type Earned = UnitTradition["id"];
const tradition = (id: Earned, kingdomId?: string): UnitTradition => ({
  id,
  at: { year: 1, season: 0, week: 0 },
  ...(kingdomId === undefined ? {} : { kingdomId }),
});
function unit(cohesion: number, traditions: UnitTradition[] = []): UnitState {
  return { ...structuredClone(game().player.units[0]!), cohesion, traditions };
}
const ids = (u: UnitState | undefined) => (u?.traditions ?? []).map((t) => t.id);
const byId = (s: GameState, id: string) => s.player.units.find((u) => u.id === id)!;
const events = (s: GameState, id: Earned) =>
  s.chronicle.events.filter((e) => e.kind === "tradition" && e.tradition === id);

/** 플레이어 쪽 명단만 채운 전투 결과. */
function result(
  side: Side,
  won: boolean,
  list: { fielded: string[]; out?: string[]; stood?: string[] },
): BattleResult {
  const mine = (xs: string[]) => (side === "a" ? { a: xs, b: [] } : { a: [], b: xs });
  const out = list.out ?? [];
  return {
    winner: won === (side === "a") ? "a" : "b",
    reason: "frontLanes",
    endRound: 8,
    duels: [],
    survivors: { a: 6, b: 6 },
    fallenGenerals: [],
    events: [],
    fielded: mine(list.fielded),
    outUnits: mine(out),
    stood: mine(list.stood ?? list.fielded.filter((x) => !out.includes(x))),
  };
}
/** 왕국과의 전투 하나를 매긴다. 때를 한 주씩 넘긴다. */
function fight(
  s: GameState,
  won: boolean,
  r: Partial<Parameters<typeof result>[2]> = {},
  siege = false,
) {
  const next = structuredClone(s);
  next.clock.week += 1;
  const fielded = r.fielded ?? ["p-u1"];
  earnTraditions(
    next,
    result("a", won, { ...r, fielded }),
    { side: "a", place: FOE, kingdomId: FOE, siege },
    content,
  );
  return next;
}

describe("얻는 조건", () => {
  it("성벽 아래: 공성을 이긴 전투에 선 부대. 야전 승리와 공성 패배로는 얻지 않는다", () => {
    const s = fight(game(), true, { fielded: ["p-u1", "p-u2"] }, true);
    expect(ids(byId(s, "p-u1"))).toEqual(["underWalls"]);
    expect(ids(byId(s, "p-u2"))).toEqual(["underWalls"]);
    expect(ids(byId(s, "p-u3"))).toEqual([]);
    expect(byId(s, "p-u1").traditions![0]).toMatchObject({ place: FOE, at: s.clock });
    expect(ids(byId(fight(game(), true), "p-u1"))).toEqual([]);
    expect(ids(byId(fight(game(), false, { out: ["p-u1"] }, true), "p-u1"))).toEqual([]);
  });

  it("버틴 자들: 진 전투에서 끝까지 남은 부대. 이탈했거나 교체로 나갔으면 아니다", () => {
    const s = fight(game(), false, {
      fielded: ["p-u1", "p-u2", "p-u3"],
      out: ["p-u2"],
      stood: ["p-u1"],
    });
    expect(ids(byId(s, "p-u1"))).toEqual(["unbroken"]);
    expect(ids(byId(s, "p-u2"))).toEqual([]);
    expect(ids(byId(s, "p-u3"))).toEqual([]);
  });

  it("용사 사냥꾼: 용사를 물리친 전투에 선 부대. 지면 얻지 않는다", () => {
    const run = (won: boolean) => {
      const s = game();
      const at = { side: "a", place: "home", heroes: true } as const;
      earnTraditions(s, result("a", won, { fielded: ["p-u1"], out: ["p-u1"] }), at, content);
      return ids(byId(s, "p-u1"));
    };
    expect(run(true)).toEqual(["heroHunter"]);
    expect(run(false)).toEqual([]);
  });

  it("피의 원한: 같은 왕국에 진 전투에서 두 번 이탈하면 생긴다. 다른 왕국은 따로 센다", () => {
    const lost = { out: ["p-u1"] };
    const one = fight(game(), false, lost);
    expect(ids(byId(one, "p-u1"))).toEqual([]);
    expect(byId(one, "p-u1").routs![FOE]).toHaveLength(1);
    const other = structuredClone(one);
    other.clock.week += 1;
    const at = { side: "a", place: "edel", kingdomId: "edel" } as const;
    earnTraditions(other, result("a", false, { fielded: ["p-u1"], ...lost }), at, content);
    expect(ids(byId(other, "p-u1"))).toEqual([]);

    const two = fight(one, false, lost);
    expect(byId(two, "p-u1").traditions).toEqual([
      { id: "grudge", at: two.clock, place: FOE, kingdomId: FOE },
    ]);
    expect(byId(two, "p-u1").routs).toBeUndefined();
    // 이긴 전투의 이탈은 세지 않는다.
    expect(byId(fight(game(), true, lost), "p-u1").routs).toBeUndefined();
  });

  it("설욕: 원한의 왕국을 이긴 전투에 서면 원한이 사라지고 설욕이 된다. 원한은 다시 생기지 않는다", () => {
    const lost = { out: ["p-u1"] };
    let s = fight(fight(game(), false, lost), false, lost);
    expect(ids(byId(fight(s, true, { fielded: ["p-u2"] }), "p-u1"))).toEqual(["grudge"]);
    s = fight(s, true, lost);
    expect(byId(s, "p-u1").traditions).toEqual([
      { id: "vengeance", at: s.clock, place: FOE, kingdomId: FOE },
    ]);
    s = fight(fight(s, false, lost), false, lost);
    expect(ids(byId(s, "p-u1"))).toEqual(["vengeance"]);
    expect(events(s, "grudge")).toHaveLength(1);
    expect(events(s, "vengeance")).toHaveLength(1);
  });

  it("3대 근위대: 서로 다른 장군 셋. 떼었다 다시 붙인 장군은 한 번이다", () => {
    const run = (generals: number[]) => {
      const s = game();
      const u = byId(s, "p-u1");
      s.chronicle.names.push({ no: 900, kind: "unit", id: u.id, name: u.name });
      s.chronicle.tenures = generals.map((general) => ({ unit: 900, general }));
      springTraditions(s, content);
      return ids(byId(s, "p-u1"));
    };
    expect(run([901, 902, 901, 902])).toEqual([]);
    expect(run([901, 902, 903])).toEqual(["threeGuards"]);
  });

  it("오래된 깃발: 창설 10년이 되는 봄, 또는 연대 70 이상인 부대의 장군이 은퇴한 봄", () => {
    const aged = game();
    const start = aged.clock.year;
    aged.clock.year = start + k.oldFlag.years - 1;
    springTraditions(aged, content);
    expect(aged.player.units.flatMap(ids)).toEqual([]);
    aged.clock.year += 1;
    springTraditions(aged, content);
    expect(aged.player.units.every((u) => ids(u).includes("oldFlag"))).toBe(true);
    expect(events(aged, "oldFlag")).toHaveLength(1);

    for (const [cohesion, want] of [
      [k.oldFlag.retireCohesion, ["oldFlag"]],
      [k.oldFlag.retireCohesion - 1, []],
    ] as const) {
      let s = game();
      s.clock.season = 3;
      const g = s.player.generals[0]!;
      for (const u of s.player.units) if (u.generalId === g.id) delete u.generalId;
      s = must(assignGeneral(s, "p-u1", g.id, content));
      byId(s, "p-u1").cohesion = cohesion;
      s.player.generals.find((x) => x.id === g.id)!.age = content.campaign.aging.forcedRetire;
      s = endSeason(s, content);
      expect(s.player.generals.find((x) => x.id === g.id)!.retired).toBe(true);
      expect(ids(byId(s, "p-u1"))).toEqual(want);
    }
  });

  it("첫 피는 연대기의 첫 승리로만 남고 전통으로 두 번 적지 않는다", () => {
    const s = fight(game(), true);
    expect(s.player.units.flatMap(ids)).toEqual([]);
    expect(s.chronicle.events.some((e) => e.kind === "tradition")).toBe(false);
  });

  it("용병에게는 생기지 않는다", () => {
    const s0 = game();
    const u = byId(s0, "p-u1");
    u.mercenary = { fee: 1, seasons: 4, seasonsLeft: 4, kingdomId: FOE };
    delete u.since;
    s0.clock.year += 20;
    const won = fight(s0, true, {}, true);
    const lost = fight(fight(s0, false, { out: ["p-u1"] }), false, { out: ["p-u1"] });
    for (const s of [won, fight(s0, false), lost]) {
      expect(byId(s, "p-u1").traditions).toBeUndefined();
      expect(byId(s, "p-u1").routs).toBeUndefined();
    }
  });
});

describe("힘", () => {
  const four = [
    tradition("underWalls"),
    tradition("unbroken"),
    tradition("heroHunter"),
    tradition("vengeance", FOE),
  ];

  it("연대 40, 60, 80에서 하나씩 깨어나고, 나중에 얻은 것이 먼저다", () => {
    const awake = (c: number) => awakeTraditions(unit(c, four), content).map((t) => t.id);
    expect(awake(39)).toEqual([]);
    expect(awake(40)).toEqual(["vengeance"]);
    expect(awake(60)).toEqual(["heroHunter", "vengeance"]);
    expect(awake(80)).toEqual(["unbroken", "heroHunter", "vengeance"]);
    expect(awake(100)).toHaveLength(3);
  });

  it("3대 근위대, 오래된 깃발, 피의 원한은 연대와 상관없이 듣고 자리를 쓰지 않는다", () => {
    const always = [tradition("threeGuards"), tradition("oldFlag"), tradition("grudge", FOE)];
    const u = (c: number) => unit(c, [tradition("underWalls"), ...always]);
    expect(awakeTraditions(u(0), content).map((t) => t.id)).toEqual(always.map((t) => t.id));
    expect(awakeTraditions(u(40), content)).toHaveLength(4);
  });

  it("값은 이번 적에게 듣는 것만이다", () => {
    const u = unit(100, [
      tradition("underWalls"),
      tradition("unbroken"),
      tradition("vengeance", FOE),
    ]);
    expect(traditionEffects(u, {}, content)).toEqual({ breakMorale: -5 });
    expect(traditionEffects(u, { kingdomId: "edel", siege: true }, content)).toEqual({
      morale: 5,
      breakMorale: -5,
    });
    expect(traditionEffects(u, { kingdomId: FOE }, content)).toEqual({
      breakMorale: -5,
      damageMult: 1.1,
    });
    const hunter = unit(100, [tradition("heroHunter")]);
    expect(traditionEffects(hunter, { heroes: true }, content)).toEqual({ damageMult: 1.1 });
    expect(traditionEffects(hunter, { kingdomId: FOE }, content)).toEqual({});
    const sworn = unit(0, [tradition("grudge", FOE)]);
    expect(traditionEffects(sworn, { kingdomId: FOE }, content)).toEqual({ morale: -5 });
    expect(traditionEffects(sworn, { kingdomId: "edel" }, content)).toEqual({});
  });

  it("예비대에도 싣고, 등급 오라의 사기에 더한다. 전통이 없는 부대의 입력은 그대로다", () => {
    const s = game();
    byId(s, "p-u1").cohesion = byId(s, "p-u2").cohesion = 50;
    byId(s, "p-u1").traditions = [tradition("underWalls")];
    byId(s, "p-u2").traditions = [tradition("underWalls")];
    const input = (id: string) =>
      ({ id, troop: "shield", cell: "F4", ability: 60, cohesion: 50, rankBonus: 3 }) as const;
    const army: ArmyInput = { units: [input("p-u1"), input("p-u3")], reserves: [input("p-u2")] };
    const got = withTraditions(army, s, { siege: true }, content);
    expect(got.units.map((u) => u.rankBonus)).toEqual([8, 3]);
    expect(got.reserves![0]!.rankBonus).toBe(8);
    expect(got.units[1]).toBe(army.units[1]);
  });
});

describe("연대를 지키는 전통", () => {
  it("오래된 깃발: 어떤 까닭으로도 연대가 30 아래로 내려가지 않고, 낮은 부대는 30이 된다", () => {
    const s = game();
    const u = byId(s, "p-u1");
    u.cohesion = 12;
    u.since = s.clock.year - k.oldFlag.years;
    springTraditions(s, content);
    expect(u.cohesion).toBe(30);
    // 승패
    applyAftermath(s.player.units, new Set([u.id]), new Set(), false, true, content);
    expect(u.cohesion).toBe(30);
    // 장군의 죽음
    const g = s.player.generals[0]!;
    for (const x of s.player.units) if (x.generalId === g.id) delete x.generalId;
    u.generalId = g.id;
    applyGeneralDeaths(s, [{ generalId: g.id, side: "a", diedRoll: true }], undefined, content);
    expect(u.generalId).toBeUndefined();
    expect(u.cohesion).toBe(30);
    // 파산과 새 장군
    s.tribute = -1e6;
    const broke = endSeason(s, content);
    expect(broke.tribute).toBeLessThan(0);
    expect(byId(broke, u.id).cohesion).toBeGreaterThanOrEqual(30);
    const led = must(assignGeneral(s, u.id, s.player.generals[0]!.id, content));
    expect(byId(led, u.id).cohesion).toBe(30);
    // 다른 부대는 0까지 내려간다.
    const plain = byId(s, "p-u2");
    plain.cohesion = 1;
    applyAftermath(s.player.units, new Set([plain.id]), new Set(), false, true, content);
    expect(plain.cohesion).toBe(0);
  });

  it("3대 근위대: 새 장군을 붙일 때 −12가 아니라 −6이다", () => {
    const drop = (traditions: UnitTradition[]) => {
      const s = game();
      const g = s.player.generals[0]!;
      for (const u of s.player.units) if (u.generalId === g.id) delete u.generalId;
      Object.assign(byId(s, "p-u1"), { cohesion: 80, traditions });
      return byId(must(assignGeneral(s, "p-u1", g.id, content)), "p-u1").cohesion - 80;
    };
    expect(drop([])).toBe(-12);
    expect(drop([tradition("threeGuards")])).toBe(-6);
  });
});

describe("두 번 세지 않는다", () => {
  it("같은 때의 같은 전투를 두 번 매겨도 전통, 이탈, 연대기가 그대로다", () => {
    const s = game();
    const at = { side: "a", place: FOE, kingdomId: FOE, siege: true } as const;
    for (const won of [false, true]) {
      const r = result("a", won, { fielded: ["p-u1", "p-u2"], out: ["p-u2"] });
      earnTraditions(s, r, at, content);
      const once = structuredClone(s);
      earnTraditions(s, r, at, content);
      expect(s).toEqual(once);
    }
    expect(byId(s, "p-u2").routs![FOE]).toHaveLength(1);
  });

  it("다른 전투에서 다시 얻지 않고, 한 전투에서 함께 얻은 부대는 연대기 한 줄이다", () => {
    let s = fight(game(), true, { fielded: ["p-u1", "p-u2"] }, true);
    s = fight(s, true, { fielded: ["p-u1", "p-u2", "p-u3"] }, true);
    expect(ids(byId(s, "p-u1"))).toEqual(["underWalls"]);
    const lines = events(s, "underWalls");
    expect(lines.map((e) => e.units!.length)).toEqual([2, 1]);
  });
});

describe("전투와 이어진다", () => {
  const all: Earned[] = ["underWalls", "unbroken", "heroHunter"];
  /** 부대 전부에 전통 넷을 준다. 자리는 셋이라 설욕까지 넣으면 성벽 아래가 잠든다. */
  function armed(s: GameState, list: readonly UnitTradition[]): GameState {
    for (const u of s.player.units) {
      u.cohesion = 100;
      u.traditions = structuredClone([...list]);
    }
    return s;
  }
  const input = (session: { input: { a: ArmyInput; b: ArmyInput } }, side: Side) =>
    session.input[side].units[0]!;

  function atField(): GameState {
    const s0 = game();
    const f = s0.player.formation;
    let s = must(
      declareExpedition(
        s0,
        { kind: "kingdom", id: FOE },
        Object.values(f.cells) as string[],
        f.reserves,
        content,
      ),
    );
    while (s.expeditions[0]!.phase !== "battle") s = must(advanceWeek(s, "continue", content));
    return s;
  }

  it("야전과 공성: 공성에서만 시작 사기가 오르고, 이기면 선 부대가 성벽 아래를 얻는다", () => {
    const base = armed(atField(), []);
    const plain = input(startExpeditionBattle(base, content), "a").rankBonus ?? 0;
    const field = armed(structuredClone(base), [
      tradition("underWalls"),
      tradition("vengeance", FOE),
    ]);
    const a = input(startExpeditionBattle(field, content), "a");
    expect(a.rankBonus ?? 0).toBe(plain);
    expect(a.damageMult).toBeCloseTo(1.1);

    const sortie = field.expeditions[0]!.units;
    let siege = must(
      resolveExpeditionBattle(field, result("a", true, { fielded: sortie }), content),
    );
    expect(siege.expeditions[0]!.phase).toBe("siege");
    siege = must(advanceWeek(siege, "continue", content));
    const b = input(startExpeditionBattle(siege, content), "b");
    expect(b.rankBonus).toBe(plain + k.underWalls.morale);

    const clean = armed(structuredClone(siege), []);
    const won = must(
      resolveExpeditionBattle(
        clean,
        result("b", true, { fielded: clean.expeditions[0]!.units }),
        content,
      ),
    );
    const got = won.player.units.filter((u) => ids(u).includes("underWalls")).map((u) => u.id);
    expect(got.sort()).toEqual([...clean.expeditions[0]!.units].sort());
  });

  it("실제로 싸운 전투의 명단으로 매긴다: 진 야전에서 남은 부대만 버틴 자들이다", () => {
    const s = atField();
    for (const u of s.player.units) u.cohesion = 0;
    for (const u of s.kingdoms[FOE]!.units) u.cohesion = 100;
    const session = startExpeditionBattle(s, content, { recordEvents: false });
    while (!isFinished(session)) stepRound(session);
    const r = finishBattle(session);
    expect(r.winner).toBe("b");
    expect(r.outUnits.a.length).toBeGreaterThan(0);
    const next = must(resolveExpeditionBattle(s, r, content));
    const held = next.player.units.filter((u) => ids(u).includes("unbroken")).map((u) => u.id);
    expect(held.sort()).toEqual([...r.stood.a].sort());
    const fled = next.player.units.filter((u) => u.routs?.[FOE] !== undefined).map((u) => u.id);
    expect(fled.sort()).toEqual([...r.outUnits.a].sort());
  });

  it("용사: 피해가 늘고, 물리치면 용사 사냥꾼이 된다", () => {
    const s = armed(
      heroInvading(heroSummer("declared")),
      all.map((id) => tradition(id)),
    );
    const a = input(startHeroBattle(s, content), "a");
    expect(a.damageMult).toBeCloseTo(1.1);
    expect(a.breakMorale).toBe(-5);
    const clean = armed(heroInvading(heroSummer("declared")), []);
    const next = must(resolveHeroes(clean, result("a", true, { fielded: ["p-u1"] }), content));
    expect(ids(byId(next, "p-u1"))).toEqual(["heroHunter"]);
  });

  it("연합군: 여러 나라라 원한과 설욕이 듣지 않고 생기지도 않는다. 버틴 자들은 생긴다", () => {
    const s = game();
    const target = Object.keys(s.kingdoms)[0]!;
    const member = Object.keys(s.kingdoms)[1]!;
    s.territories[target] = {
      kingdomId: target,
      status: "ruined",
      since: { ...s.clock },
      garrison: [],
      unrest: 0,
      tax: 0,
    } as unknown as GameState["territories"][string];
    s.clock.season = 3;
    s.coalition = {
      members: [member],
      target,
      phase: "invading",
      declaredAt: { ...s.clock },
      tactic: "bulwark",
    } as CoalitionState;
    armed(s, [tradition("vengeance", member), tradition("grudge", target)]);
    const a = input(startDefenseBattle(s, content), "a");
    const plain = input(startDefenseBattle(armed(structuredClone(s), []), content), "a");
    expect(a).toEqual(plain);
    armed(s, []);
    const lost = result("a", false, { fielded: ["p-u1", "p-u2"], out: ["p-u2"] });
    const next = must(resolveDefense(s, lost, content));
    expect(ids(byId(next, "p-u1"))).toEqual(["unbroken"]);
    expect(byId(next, "p-u2").routs).toBeUndefined();
  });

  it("반란: 그 왕국과의 전투다", () => {
    const s = game();
    const garrison = ["p-u1", "p-u2"];
    s.territories[FOE] = {
      kingdomId: FOE,
      status: "vassal",
      since: { ...s.clock },
      garrison,
      unrest: 90,
      tax: content.campaign.conquest.vassalTax,
    };
    s.rebellions = [
      { kingdomId: FOE, formation: { cells: { F3: "p-u1", F4: "p-u2" }, reserves: [] } },
    ];
    byId(s, "p-u1").traditions = [tradition("grudge", FOE)];
    const plain = structuredClone(s);
    delete byId(plain, "p-u1").traditions;
    const morale = (x: GameState) => input(startRebellionBattle(x, content), "a").rankBonus ?? 0;
    expect(morale(s) - morale(plain)).toBe(k.grudge.morale);
    const next = must(resolveRebellion(s, result("a", true, { fielded: garrison }), content));
    expect(ids(byId(next, "p-u1"))).toEqual(["vengeance"]);
    expect(ids(byId(next, "p-u2"))).toEqual([]);
  });
});

describe("창설과 떠남", () => {
  it("새 게임과 창설한 부대에는 창설 연도가 있고, 왕국의 부대에는 없다", () => {
    const s = { ...game(), tribute: 10_000 };
    s.clock = { ...s.clock, year: 4 };
    const next = must(foundUnit(s, "shield", content));
    expect(next.player.units.at(-1)!.since).toBe(4);
    expect(next.player.units.slice(0, -1).every((u) => u.since === 1)).toBe(true);
    const foreign = Object.values(next.kingdoms).flatMap((x) => x.units);
    expect(foreign.some((u) => u.since !== undefined)).toBe(false);
  });

  it("판 부대의 전통은 그때의 이름과 함께 연대기에 남는다", () => {
    let s = atRank(fight(game(), true, {}, true), "overlord", content);
    const u = byId(s, "p-u1");
    const no = chronicleUnitNo(s.chronicle, u)!;
    s = must(sellUnit(s, "p-u1", content));
    expect(s.player.units.some((x) => x.id === "p-u1")).toBe(false);
    expect(events(s, "underWalls")[0]!.units).toEqual([no]);
    expect(s.chronicle.names.find((n) => n.no === no)).toMatchObject({ name: u.name, gone: true });
  });

  it("저장하고 불러와도 같다", () => {
    const lost = { out: ["p-u1"] };
    const s = fight(fight(fight(game(), false, lost), false, { out: ["p-u2"] }), false, lost);
    expect(must(parseSave(serializeGame(s), content))).toEqual(s);
  });
});

it("데이터: 전통 여덟의 이름이 문자열에 있다", () => {
  const all: TraditionId[] = [
    "firstBlood",
    "underWalls",
    "unbroken",
    "heroHunter",
    "threeGuards",
    "oldFlag",
    "grudge",
    "vengeance",
  ];
  const strings = content.strings as Record<string, string>;
  for (const id of all) expect(strings[`tradition.${id}`]).toBeTruthy();
});

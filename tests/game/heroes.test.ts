import { describe, expect, it } from "vitest";
import { loadContent } from "@content/load";
import { finishBattle, isFinished, simulateBattle, stepRound } from "@engine/battle/simulate";
import type { BattleResult, CellId } from "@engine/battle/types";
import { createRng } from "@engine/rng";
import { autoSeason, type AutoWarOptions } from "@game/autoplay";
import { defendersAt } from "@game/defense";
import { deployView } from "@game/deployView";
import { declareExpedition, defaultSortie } from "@game/expedition";
import { barracksCapacity, drillLimit } from "@game/facilities";
import { assignCells } from "@game/formation";
import {
  heroArmy,
  heroChance,
  homeDefense,
  homeSiege,
  resolveHeroes,
  setHomeDefense,
  springHeroes,
  startHeroBattle,
  turnHeroes,
} from "@game/heroes";
import { homeBattleError } from "@game/homeBattle";
import { atRank } from "@game/levels";
import { newGame } from "@game/newGame";
import type { Result } from "@game/result";
import { parseSave, serializeGame, shouldAutosave } from "@game/save";
import { applyDecision, endSeason } from "@game/season";
import { appointStaff } from "@game/staff";
import { isRuined } from "@game/territory";
import type { GameState } from "@game/types";

/** T117: 용사 원정의 규칙(기획서 21.2절, Q-055·Q-056). */

const content = loadContent();
const rule = content.campaign.heroRaid;
/** 위협도만 문턱을 넘으면 반드시 오게 한 데이터. */
const sure = {
  ...content,
  campaign: {
    ...content.campaign,
    threat: { ...content.campaign.threat, hero: { ...content.campaign.threat.hero, mult: 1 } },
  },
};

function must<T>(r: Result<T>): T {
  if (!r.ok) throw new Error(r.error);
  return r.state;
}

function game(threat = 100, seed = 3): GameState {
  const s = atRank(newGame(seed, content), "demon", content);
  delete s.prologue;
  s.lord.threat = threat;
  return s;
}

/** 용사가 와 있는 가을 첫머리. */
function invaded(s = game()): GameState {
  springHeroes(s, sure);
  s.clock = { ...s.clock, season: 2, week: 0 };
  s.heroRaid!.phase = "invading";
  return s;
}

function result(winner: "a" | "b", outB: string[] = []): BattleResult {
  return {
    winner,
    reason: "rout",
    fallenGenerals: [],
    outUnits: { a: [], b: outB },
    fielded: { a: [], b: [] },
    stood: { a: [], b: [] },
  } as unknown as BattleResult;
}

const newsKeys = (s: GameState) => s.news.map((n) => n.textKey);

describe("판정", () => {
  it("확률은 (위협도 − 50) × 0.02이고 60 미만이면 0이다", () => {
    expect(heroChance(game(59.9), content)).toBe(0);
    expect(heroChance(game(60), content)).toBeCloseTo(0.2);
    expect(heroChance(game(75), content)).toBeCloseTo(0.5);
    expect(heroChance(game(100), content)).toBe(1);
  });

  it("연합군이 있거나 이미 떠났거나 엔딩이 난 해에는 오지 않는다", () => {
    const league = game();
    league.coalition = {
      members: ["bern"],
      target: "solas",
      phase: "declared",
      declaredAt: { ...league.clock },
      tactic: "bulwark",
    };
    expect(heroChance(league, content)).toBe(0);
    const twice = game();
    springHeroes(twice, sure);
    expect(heroChance(twice, content)).toBe(0);
    const over = game();
    over.ending = { kind: "conquest", when: { ...over.clock } } as unknown as NonNullable<
      GameState["ending"]
    >;
    expect(heroChance(over, content)).toBe(0);
  });

  it("해마다 4~6명이 배치표의 칸에 겹치지 않게 서고, 게임 rng는 그대로다", () => {
    const sizes = new Set<number>();
    const parties = new Set<string>();
    for (let year = 1; year <= 60; year += 1) {
      const s = game();
      s.clock.year = year;
      const rng = structuredClone(s.rngState);
      springHeroes(s, sure);
      expect(s.rngState).toEqual(rng);
      const raid = s.heroRaid!;
      const ids = Object.values(raid.cells);
      const known = rule.parties.find((p) => p.id === raid.party)!.members.map((m) => m.id);
      expect(new Set(ids).size).toBe(ids.length);
      expect(ids.every((id) => known.includes(id))).toBe(true);
      sizes.add(ids.length);
      parties.add(raid.party);
    }
    expect([...sizes].sort()).toEqual([4, 5, 6]);
    expect(parties.size).toBe(2);
  });

  it("데이터: 파티마다 6명, 능력 90~100, 이름이 겹치지 않고, 배치표의 칸도 겹치지 않는다", () => {
    const ids = rule.parties.flatMap((p) => p.members.map((m) => m.id));
    expect(new Set(ids).size).toBe(12);
    for (const p of rule.parties) {
      expect(p.members).toHaveLength(6);
      expect(new Set(p.members.map((m) => m.job)).size).toBe(6);
      expect(p.members.every((m) => m.ability >= 90 && m.ability <= 100)).toBe(true);
    }
    for (const l of rule.layouts) expect(new Set(Object.values(l)).size).toBe(6);
  });
});

describe("소식과 도착", () => {
  it("여름 첫머리에 소식이 들리고 가을 첫머리에 와서 다른 일을 막는다", () => {
    const s = game();
    springHeroes(s, sure);
    expect(s.heroRaid!.phase).toBe("hidden");
    expect(newsKeys(s)).not.toContain("news.war.heroes.declared");
    const summer = endSeason(s, content);
    expect(summer.heroRaid!.phase).toBe("declared");
    expect(newsKeys(summer)).toContain("news.war.heroes.declared");
    const autumn = endSeason(summer, content);
    expect(autumn.heroRaid!.phase).toBe("invading");
    expect(homeBattleError(autumn)).toBe("heroesPending");
    expect(applyDecision(autumn, { kind: "tribute" } as never, content)).toEqual({
      ok: false,
      error: "heroesPending",
    });
  });

  it("첩보관이 있으면 봄에 바로 들린다", () => {
    const s = game();
    s.player.generals[0]!.retired = true;
    const seated = must(appointStaff(s, "spy", s.player.generals[0]!.id));
    springHeroes(seated, sure);
    expect(seated.heroRaid!.phase).toBe("declared");
    expect(newsKeys(seated)).toContain("news.war.heroes.declared");
  });

  it("막을 부대가 없으면 싸우지 않고 진다", () => {
    const s = game();
    springHeroes(s, sure);
    s.player.units = [];
    s.clock.season = 2;
    turnHeroes(s, content);
    expect(s.heroRaid).toBeUndefined();
    expect(newsKeys(s)).toContain("news.war.heroes.lost.none");
  });
});

describe("방어 배치", () => {
  it("원정에 나간 부대와 주둔한 부대는 나오지 못한다", () => {
    const s = game();
    const sortie = defaultSortie(s, content)!;
    const go = (id: string) =>
      declareExpedition(s, { kind: "kingdom", id }, sortie.units, sortie.reserves, content);
    const target = Object.keys(s.kingdoms).find((id) => go(id).ok)!;
    const out = must(go(target));
    out.player.units.push({ ...structuredClone(out.player.units[0]!), id: "home1" });
    const home = defendersAt(out).map((u) => u.id);
    expect(home.some((id) => sortie.units.includes(id))).toBe(false);
    out.territories[target] = {
      kingdomId: target,
      status: "ruined",
      since: { ...out.clock },
      garrison: [home[0]!],
    };
    expect(defendersAt(out).map((u) => u.id)).not.toContain(home[0]);
    expect(defendersAt(out, target).map((u) => u.id)).toContain(home[0]);
  });

  it("고른 배치로 싸우고 본거지 편성은 그대로다", () => {
    const s = invaded();
    const f = assignCells(
      defendersAt(s),
      content.tactics.wedge.map((x) => x.cell as CellId),
      content,
    );
    const next = must(setHomeDefense(s, f.cells, [], content));
    expect(homeDefense(next, content).cells).toEqual(f.cells);
    expect(next.player.formation).toEqual(s.player.formation);
    expect(setHomeDefense(s, {}, [], content)).toEqual({ ok: false, error: "sortieCount" });
    expect(setHomeDefense(game(), f.cells, [], content)).toEqual({ ok: false, error: "noHeroes" });
  });

  it("배치 화면은 본거지의 성문과 성벽을 보여 주고 용사는 안개로 둔다", () => {
    const s = invaded();
    s.player.facilities.wall = 20;
    const v = deployView(s, content)!;
    expect(v.targetKind).toBe("heroes");
    expect(v.siege).toEqual({ gateHp: rule.gate.base + 20 * rule.gate.perWall, wall: 20 });
    expect(v.enemy).toEqual({ kind: "fog", level: 0 });
  });
});

describe("결과", () => {
  it("물리치면 위협도 −20, 공물, 경험이 오르고 시설은 그대로다", () => {
    const s = invaded();
    const n = must(resolveHeroes(s, result("a"), content));
    expect(n.lord.threat).toBe(80);
    expect(n.tribute).toBe(s.tribute + rule.reward.tribute);
    expect(n.lord.xp + n.lord.level * 1e6).toBeGreaterThan(s.lord.xp + s.lord.level * 1e6);
    expect(n.player.facilities).toEqual(s.player.facilities);
    expect(n.heroRaid).toBeUndefined();
    expect(n.log.at(-1)).toMatchObject({ kind: "reward.heroes", amount: rule.reward.tribute });
    expect(homeBattleError(n)).toBeUndefined();
    expect(shouldAutosave(s, n)).toBe(true);
  });

  it("위협도는 가진 땅의 바닥 아래로 내려가지 않는다", () => {
    const s = invaded();
    for (const id of Object.keys(s.kingdoms).slice(0, 8)) {
      s.territories[id] = { kingdomId: id, status: "ruined", since: { ...s.clock }, garrison: [] };
      expect(isRuined(s, id)).toBe(true);
    }
    s.lord.threat = 62;
    const floor = 8 * content.campaign.threat.floor.ruin;
    expect(floor).toBeGreaterThan(62 - rule.easeThreat);
    expect(must(resolveHeroes(s, result("a"), content)).lord.threat).toBe(floor);
  });

  it("지면 오른 시설 하나가 한 단계 무너지고 부대는 잃지 않는다", () => {
    const hit = new Set<string>();
    for (let year = 1; year <= 40; year += 1) {
      const s = invaded();
      s.clock.year = year;
      s.player.facilities = { training: 3, barracks: 3, wall: 20 };
      const n = must(resolveHeroes(s, result("b"), content));
      const was = s.player.facilities;
      const now = n.player.facilities;
      const lost = (["wall", "training", "barracks"] as const).filter((k) => now[k] !== was[k]);
      expect(lost).toHaveLength(1);
      hit.add(lost[0]!);
      expect(was[lost[0]!] - now[lost[0]!]).toBe(
        lost[0] === "wall" ? content.campaign.facilities.wallStep : 1,
      );
      expect(newsKeys(n)).toContain(`news.war.heroes.lost.${lost[0]}`);
      expect(n.player.units).toHaveLength(s.player.units.length);
      expect(n.lord.threat).toBe(s.lord.threat);
      expect(n.ending).toBeUndefined();
    }
    expect([...hit].sort()).toEqual(["barracks", "training", "wall"]);
  });

  it("시작 값인 시설은 무너지지 않는다", () => {
    const s = invaded();
    s.player.facilities = { ...content.campaign.start.facilities };
    const n = must(resolveHeroes(s, result("b"), content));
    expect(n.player.facilities).toEqual(s.player.facilities);
    expect(newsKeys(n)).toContain("news.war.heroes.lost.none");
  });

  it("병영이 무너져 정원을 넘어도 부대는 그대로고, 훈련 방침은 새 한도까지만 남는다", () => {
    const s = invaded();
    s.player.facilities = { training: 2, barracks: 1, wall: 0 };
    for (const u of s.player.units.slice(0, drillLimit(s, content))) u.drill = "ability" as never;
    const t = must(resolveHeroes(s, result("b"), content));
    expect(t.player.facilities.training).toBe(1);
    expect(t.player.units.filter((u) => u.drill !== null)).toHaveLength(
      Math.min(drillLimit(t, content), s.player.units.length),
    );

    const b = invaded();
    b.player.facilities = { training: 1, barracks: 2, wall: 0 };
    const seed = b.player.units[0]!;
    while (b.player.units.length < barracksCapacity(b, content)) {
      b.player.units.push({ ...structuredClone(seed), id: `x${b.player.units.length}` });
    }
    const n = must(resolveHeroes(b, result("b"), content));
    expect(n.player.facilities.barracks).toBe(1);
    expect(n.player.units).toHaveLength(b.player.units.length);
    expect(n.player.units.length).toBeGreaterThan(barracksCapacity(n, content));
  });
});

describe("생존 이어받기", () => {
  it("쓰러진 용사는 다시 오지 않고, 살아남은 용사는 자라지 않는다", () => {
    const s = invaded();
    const raid = s.heroRaid!;
    const [dead, ...rest] = Object.values(raid.cells);
    const n = must(resolveHeroes(s, result("b", [dead!]), content));
    expect(n.fallenHeroes).toEqual([dead]);
    for (let year = 2; year <= 40; year += 1) {
      const y = structuredClone(n);
      y.clock = { year, season: 0, week: 0 };
      springHeroes(y, sure);
      const came = Object.values(y.heroRaid!.cells);
      expect(came).not.toContain(dead);
      for (const u of heroArmy(y.heroRaid!, content).units.filter((x) => rest.includes(x.id))) {
        expect(u.ability).toBe(heroArmy(raid, content).units.find((x) => x.id === u.id)!.ability);
      }
    }
  });

  it("살아남은 사람이 넷보다 적은 파티는 오지 않고, 둘 다 그러면 끝이다", () => {
    const s = game();
    const [a, b] = rule.parties;
    s.fallenHeroes = a!.members.slice(0, 3).map((m) => m.id);
    for (let year = 1; year <= 20; year += 1) {
      const y = structuredClone(s);
      y.clock.year = year;
      springHeroes(y, sure);
      expect(y.heroRaid!.party).toBe(b!.id);
    }
    s.fallenHeroes.push(...b!.members.slice(0, 3).map((m) => m.id));
    expect(heroChance(s, content)).toBe(0);
  });

  it("전투가 끝난 세이브에 남는 용사의 정보는 쓰러진 id뿐이다", () => {
    const s = invaded();
    const dead = Object.values(s.heroRaid!.cells)[0]!;
    const n = must(resolveHeroes(s, result("a", [dead]), content));
    const text = serializeGame(n);
    const heroIds = rule.parties.flatMap((p) => p.members.map((m) => m.id));
    expect(heroIds.filter((id) => text.includes(`"${id}"`))).toEqual([dead]);
    expect(must(parseSave(text, content) as Result<GameState>).fallenHeroes).toEqual([dead]);
  });

  it("와 있는 중에 저장하고 불러도 같다", () => {
    const s = invaded();
    expect(must(parseSave(serializeGame(s), content) as Result<GameState>)).toEqual(s);
  });
});

describe("전투", () => {
  it("용사는 체력과 결투 배율을 지닌 한 사람이고, 싸움은 끝까지 간다", () => {
    const s = invaded();
    const army = heroArmy(s.heroRaid!, content);
    for (const u of army.units) {
      expect(u).toMatchObject({
        hpMult: rule.hpMult,
        duelDamageMult: rule.duelDamage,
        cohesion: rule.cohesion,
      });
    }
    const session = startHeroBattle(s, content, { recordEvents: false });
    while (!isFinished(session)) stepRound(session);
    const r = finishBattle(session);
    const n = must(resolveHeroes(s, r, content));
    expect(n.fallenHeroes ?? []).toEqual(r.outUnits.b);
  });

  it("성벽이 높을수록 성문이 두껍고 더 잘 막는다", () => {
    expect(homeSiege(0, content).gateHp).toBe(rule.gate.base);
    expect(homeSiege(40, content).gateHp).toBeGreaterThan(homeSiege(20, content).gateHp);
    const s = invaded();
    const b = heroArmy(s.heroRaid!, content);
    const a = {
      units: content.tactics.bulwark.map((x, i) => ({
        id: `a${i}`,
        troop: x.troop,
        cell: x.cell as CellId,
        ability: 80,
        cohesion: 80,
      })),
    };
    const wins = (wall: number) =>
      Array.from({ length: 60 }, (_, i) =>
        simulateBattle(
          { a, b, siege: homeSiege(wall, content), recordEvents: false },
          content,
          createRng(i),
        ),
      ).filter((r) => r.winner === "a").length;
    expect(wins(40)).toBeGreaterThan(wins(0));
  });

  it("자동 진행은 용사를 막고 기록한다", () => {
    const s = invaded();
    const r = autoSeason(s, "conquestVassal", content);
    expect(r.summary.heroBattles).toHaveLength(1);
    expect(r.state.heroRaid).toBeUndefined();
  });

  it("자동 진행은 소식을 들으면 정찰하고 여름 원정을 쉬고 안 칸을 비킨다(T119)", () => {
    const s = game();
    s.tribute = 1000;
    springHeroes(s, sure);
    s.clock = { ...s.clock, season: 1, week: 0 };
    s.heroRaid!.phase = "declared";
    const foe = Object.keys(s.heroRaid!.cells);
    const seen: { level: number; overlap: number }[] = [];
    const war: AutoWarOptions = {
      formation: "confirm",
      defend: true,
      onHeroes: (x) => {
        const { cells } = homeDefense(x, content);
        const overlap = foe.filter((c) => c in cells).length;
        seen.push({ level: x.heroRaid!.report?.level ?? 0, overlap });
      },
    };
    const n = 12;
    for (let i = 0; i < n; i += 1) {
      const start = { ...s, rngState: createRng(i).getState() };
      const summer = autoSeason(start, "conquestVassal", content, undefined, undefined, war);
      expect(summer.summary.battles).toHaveLength(0);
      expect(summer.summary.retreats).toHaveLength(0);
      if (summer.state.heroRaid !== undefined) {
        autoSeason(summer.state, "conquestVassal", content, undefined, undefined, war);
      }
    }
    expect(seen).toHaveLength(n);
    const known = seen.filter((x) => x.level >= 3);
    expect(known.length).toBeGreaterThan(0);
    for (const x of known) expect(x.overlap).toBe(0);
  });
});

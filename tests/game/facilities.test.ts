import { describe, expect, it } from "vitest";
import { loadContent } from "@content/load";
import { statsFromAbility } from "@game/units";
import {
  barracksCapacity,
  barracksMax,
  buildCost,
  foundAbility,
  foundCost,
  foundUnit,
} from "@game/facilities";
import { seasonForecast } from "@game/forecast";
import { atRank } from "@game/levels";
import { newGame } from "@game/newGame";
import type { Result } from "@game/result";
import { parseSave, serializeGame } from "@game/save";
import { applyDecision, endSeason } from "@game/season";
import type { ConstructionKind, GameState } from "@game/types";

/** 3단계 T30: 시설 건설과 부대 창설. 기획서 9장, 20.1절. */

const content = loadContent();
const f = content.campaign.facilities;

function must(r: Result<GameState>): GameState {
  if (!r.ok) throw new Error(r.error);
  return r.state;
}

function rich(state: GameState, tribute = 10_000): GameState {
  return { ...state, tribute };
}

function build(state: GameState, facility: ConstructionKind): Result<GameState> {
  return applyDecision(state, { kind: "build", facility }, content);
}

/** 공사를 끝까지 돌린다: 짓고, 계절을 넘긴다. */
function buildAndFinish(state: GameState, facility: ConstructionKind): GameState {
  return endSeason(must(build(rich(state), facility)), content);
}

describe("시설 건설 (작업 지시서 T30)", () => {
  it("시작 시설은 훈련 1, 병영 1, 성벽 0이다", () => {
    expect(newGame(1, content).player.facilities).toEqual({ training: 1, barracks: 1, wall: 0 });
  });

  it("건설은 큰 결정 하나와 공물을 쓰고, 공물 내역에 남는다", () => {
    const s = rich(newGame(1, content), 500);
    const next = must(build(s, "training"));
    expect(next.decisionsLeft).toBe(s.decisionsLeft - 1);
    expect(next.tribute).toBe(500 - f.trainingCost);
    expect(next.construction).toEqual({
      kind: "training",
      doneAt: { year: s.clock.year, season: 1, week: 0 },
    });
    expect(next.log.at(-1)).toEqual({
      when: s.clock,
      kind: "build.facility",
      amount: -f.trainingCost,
    });
    // 이미 쓴 돈으로 수지에 보인다.
    expect(seasonForecast(next, content).lines).toContainEqual({
      kind: "build.facility",
      amount: -f.trainingCost,
      count: 1,
      booked: true,
    });
    // 아직 완공 전이다.
    expect(next.player.facilities.training).toBe(1);
  });

  it("비용: 훈련 80, 병영은 올라갈 등급 × 100, 성벽 120", () => {
    const s = newGame(1, content);
    expect(buildCost(s, "training", content)).toBe(80);
    expect(buildCost(s, "barracks", content)).toBe(200);
    expect(buildCost(s, "wall", content)).toBe(120);
  });

  it("완공은 다음 계절 0주다", () => {
    const s = must(build(rich(newGame(1, content)), "barracks"));
    const next = endSeason(s, content);
    expect(next.clock).toEqual({ year: 1, season: 1, week: 0 });
    expect(next.player.facilities.barracks).toBe(2);
    expect(next.construction).toBeNull();
  });

  it("겨울에 지으면 다음 해 봄 0주에 완공된다", () => {
    let s = rich(newGame(1, content));
    for (let i = 0; i < 3; i += 1) s = endSeason(s, content);
    expect(s.clock.season).toBe(3);
    const next = endSeason(must(build(s, "wall")), content);
    expect(next.clock).toEqual({ year: 2, season: 0, week: 0 });
    expect(next.player.facilities.wall).toBe(f.wallStep);
    expect(next.construction).toBeNull();
  });

  it("공물이 모자라면 거부하고 상태는 그대로다", () => {
    const s = rich(newGame(1, content), f.trainingCost - 1);
    const r = build(s, "training");
    expect(r).toEqual({ ok: false, error: "notEnoughTribute" });
    expect(s.decisionsLeft).toBe(content.campaign.season.decisions);
    expect(build(rich(s, f.trainingCost), "training").ok).toBe(true);
  });

  it("공사 중에는 다른 시설을 시작할 수 없다", () => {
    const s = must(build(rich(newGame(1, content)), "training"));
    expect(s.decisionsLeft).toBeGreaterThan(0);
    for (const kind of ["training", "barracks", "wall"] as const) {
      expect(build(s, kind)).toEqual({ ok: false, error: "constructionBusy" });
    }
    // 완공 뒤에는 다시 지을 수 있다.
    expect(build(endSeason(s, content), "wall").ok).toBe(true);
  });

  it("큰 결정이 없으면 거부한다", () => {
    const s = { ...rich(newGame(1, content)), decisionsLeft: 0 };
    expect(build(s, "training")).toEqual({ ok: false, error: "noDecisionsLeft" });
  });

  it("훈련 시설은 5곳까지다", () => {
    let s = newGame(1, content);
    for (let i = s.player.facilities.training; i < f.trainingMax; i += 1) {
      s = buildAndFinish(s, "training");
    }
    expect(s.player.facilities.training).toBe(f.trainingMax);
    expect(build(rich(s), "training")).toEqual({ ok: false, error: "facilityMax" });
  });

  it("성벽은 +10씩 40까지다", () => {
    let s = newGame(1, content);
    while (s.player.facilities.wall < f.wallMax) s = buildAndFinish(s, "wall");
    expect(s.player.facilities.wall).toBe(40);
    expect(build(rich(s), "wall")).toEqual({ ok: false, error: "facilityMax" });
  });

  it("병영 등급 상한은 악마 등급을 따른다: 잔불·흉마귀 2, 악마 3", () => {
    let s = newGame(1, content);
    expect(barracksMax(s, content)).toBe(2);
    s = buildAndFinish(s, "barracks");
    expect(s.player.facilities.barracks).toBe(2);
    expect(build(rich(s), "barracks")).toEqual({ ok: false, error: "barracksRank" });
    expect(build(rich(atRank(s, "fiend", content)), "barracks")).toEqual({
      ok: false,
      error: "barracksRank",
    });
    const demon = atRank(s, "demon", content);
    expect(barracksMax(demon, content)).toBe(3);
    const three = buildAndFinish(demon, "barracks");
    expect(three.player.facilities.barracks).toBe(3);
    expect(build(rich(three), "barracks")).toEqual({ ok: false, error: "barracksRank" });
  });

  it("병영은 표의 끝(5등급)을 넘지 않는다", () => {
    const s = newGame(1, content);
    const top = {
      ...s,
      player: { ...s.player, facilities: { ...s.player.facilities, barracks: 5 } },
    };
    const c = structuredClone(content);
    c.campaign.levels.ranks = c.campaign.levels.ranks.map((r) => ({ ...r, barracksCap: 9 }));
    expect(applyDecision(rich(top), { kind: "build", facility: "barracks" }, c)).toEqual({
      ok: false,
      error: "facilityMax",
    });
  });

  it("훈련 시설이 늘면 운영비도 는다", () => {
    const s = buildAndFinish(newGame(1, content), "training");
    expect(s.player.facilities.training).toBe(2);
    const line = seasonForecast(s, content).lines.find((l) => l.kind === "upkeep.facilities");
    expect(line?.amount).toBe(-2 * content.campaign.economy.facilityUpkeep);
  });

  it("공사와 성벽은 저장하고 불러와도 같다. 성벽이 없던 세이브는 0이다", () => {
    const s = must(build(rich(newGame(1, content)), "wall"));
    const back = parseSave(serializeGame(s), content);
    expect(back.ok && back.state).toEqual(s);
    const raw = JSON.parse(serializeGame(s)) as { player: { facilities: Record<string, number> } };
    delete raw.player.facilities.wall;
    const old = parseSave(JSON.stringify(raw), content);
    expect(old.ok && old.state.player.facilities.wall).toBe(0);
  });
});

describe("부대 창설 (작업 지시서 T30)", () => {
  it("병영 등급이 정원과 창설 능력을 정한다", () => {
    const s = newGame(1, content);
    const at = (level: number) => ({
      ...s,
      player: { ...s.player, facilities: { ...s.player.facilities, barracks: level } },
    });
    expect([1, 2, 3, 4, 5].map((l) => barracksCapacity(at(l), content))).toEqual([
      16, 20, 26, 32, 40,
    ]);
    expect([1, 2, 3, 4, 5].map((l) => foundAbility(at(l), content))).toEqual([40, 48, 56, 64, 72]);
    expect([1, 2, 3, 4, 5].map((l) => foundCost(at(l), content))).toEqual([40, 50, 60, 70, 80]);
  });

  it("창설: 비용 30 + 등급 × 10, 연대 10, 주 능력 = 창설 능력, 나머지 × 0.6. 큰 결정을 쓰지 않는다", () => {
    const s = rich(newGame(1, content), 100);
    const next = must(foundUnit(s, "cavalry", content));
    expect(next.player.units).toHaveLength(s.player.units.length + 1);
    const u = next.player.units.at(-1)!;
    expect(u).toMatchObject({
      troop: "cavalry",
      foundStat: 40,
      cohesion: 10,
      drill: null,
      aptitudeBonus: {},
    });
    expect(u.generalId).toBeUndefined();
    expect(u.stats).toEqual(statsFromAbility("cavalry", 40, content));
    expect(u.stats.spd).toBe(40);
    expect(u.stats.hp).toBeCloseTo(40 * content.balance.unit.offStatMult);
    expect(s.player.units.map((x) => x.name)).not.toContain(u.name);
    expect(s.player.units.map((x) => x.id)).not.toContain(u.id);
    expect(next.tribute).toBe(100 - 40);
    expect(next.decisionsLeft).toBe(s.decisionsLeft);
    expect(next.rngState).toEqual(s.rngState);
    expect(next.log.at(-1)).toEqual({ when: s.clock, kind: "found.unit", amount: -40 });
  });

  it("같은 상태에서 창설하면 같은 부대가 나온다", () => {
    const s = rich(newGame(7, content));
    expect(must(foundUnit(s, "shield", content))).toEqual(must(foundUnit(s, "shield", content)));
  });

  it("병영 2등급이면 창설 능력 48, 비용 50이다", () => {
    const s = buildAndFinish(newGame(1, content), "barracks");
    const next = must(foundUnit(rich(s, 50), "archer", content));
    expect(next.player.units.at(-1)!.foundStat).toBe(48);
    expect(next.tribute).toBe(0);
  });

  it("공물이 모자라면 거부한다", () => {
    const s = rich(newGame(1, content), 39);
    expect(foundUnit(s, "shield", content)).toEqual({ ok: false, error: "notEnoughTribute" });
  });

  it("정원을 넘는 창설은 거부한다", () => {
    let s = rich(newGame(1, content));
    const cap = barracksCapacity(s, content);
    while (s.player.units.length < cap) s = must(foundUnit(s, "shield", content));
    expect(s.player.units).toHaveLength(16);
    expect(new Set(s.player.units.map((u) => u.id)).size).toBe(16);
    expect(new Set(s.player.units.map((u) => u.name)).size).toBe(16);
    expect(foundUnit(s, "shield", content)).toEqual({ ok: false, error: "barracksFull" });
  });

  it("없는 병종은 거부한다", () => {
    expect(foundUnit(rich(newGame(1, content)), "dragon" as never, content)).toEqual({
      ok: false,
      error: "unknownTroop",
    });
  });

  it("부대가 빠진 자리 번호를 다시 쓰지 않는다", () => {
    const s = rich(newGame(1, content));
    const fewer = {
      ...s,
      player: { ...s.player, units: s.player.units.filter((u) => u.id !== "p-u3") },
    };
    const next = must(foundUnit(fewer, "shield", content));
    expect(next.player.units.at(-1)!.id).toBe(`p-u${s.player.units.length + 1}`);
  });
});

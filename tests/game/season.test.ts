import { createHash } from "node:crypto";
import { drillLimit } from "@game/facilities";
import { describe, expect, it } from "vitest";
import { loadContent } from "@content/load";
import { newGame } from "@game/newGame";
import {
  applyDecision,
  endSeason,
  isBankrupt,
  jointActive,
  nextClock,
  setDrill,
  trainUnit,
} from "@game/season";
import type { GameState, UnitState } from "@game/types";
import { statsFromAbility } from "@game/units";

/** 2단계 T15: 계절 턴 엔진. */

const content = loadContent();
const { campaign } = content;
const WEEKS = campaign.season.weeks;

function must<T>(r: { ok: true; state: T } | { ok: false; error: string }): T {
  if (!r.ok) throw new Error(r.error);
  return r.state;
}

function hash(state: GameState): string {
  return createHash("sha256").update(JSON.stringify(state)).digest("hex");
}

function unit(troop: UnitState["troop"], ability: number, cohesion = 20): UnitState {
  return {
    id: "x",
    name: "x",
    troop,
    stats: statsFromAbility(troop, ability, content),
    foundStat: ability,
    cohesion,
    aptitudeBonus: {},
    drill: null,
  };
}

/** 정해진 결정 순서로 4계절을 돈다. */
function playYear(seed: number): GameState {
  let s = newGame(seed, content);
  const [u1, u2] = s.player.units;
  s = must(setDrill(s, u1!.id, "front", content));
  s = must(setDrill(s, u2!.id, "formation", content));
  for (let i = 0; i < 4; i += 1) {
    s = must(applyDecision(s, { kind: "pass" }, content));
    s = endSeason(s, content);
  }
  return s;
}

describe("계절 턴 (작업 지시서 T15)", () => {
  it("같은 상태와 같은 결정 순서면 4계절 뒤 상태 해시가 같다", () => {
    expect(hash(playYear(11))).toBe(hash(playYear(11)));
    expect(hash(playYear(11))).not.toBe(hash(playYear(12)));
  });

  it("입력 상태를 바꾸지 않는다", () => {
    const s = newGame(1, content);
    const before = JSON.stringify(s);
    endSeason(s, content);
    applyDecision(s, { kind: "pass" }, content);
    setDrill(s, s.player.units[0]!.id, "back", content);
    expect(JSON.stringify(s)).toBe(before);
  });

  it("시계: 봄 → 여름 → 가을 → 겨울 → 다음 해 봄, 주는 0으로", () => {
    let s = newGame(1, content);
    const seen: string[] = [];
    for (let i = 0; i < 5; i += 1) {
      seen.push(`${s.clock.year}-${s.clock.season}-${s.clock.week}`);
      s = endSeason(s, content);
    }
    expect(seen).toEqual(["1-0-0", "1-1-0", "1-2-0", "1-3-0", "2-0-0"]);
    expect(nextClock({ year: 3, season: 3, week: 7 })).toEqual({ year: 4, season: 0, week: 0 });
  });

  it("결정은 계절당 3회이고, 다 쓰면 거부된다. 계절이 바뀌면 3회로 돌아온다", () => {
    let s = newGame(1, content);
    for (let i = 0; i < campaign.season.decisions; i += 1) {
      s = must(applyDecision(s, { kind: "pass" }, content));
    }
    expect(s.decisionsLeft).toBe(0);
    expect(applyDecision(s, { kind: "pass" }, content)).toEqual({
      ok: false,
      error: "noDecisionsLeft",
    });
    expect(endSeason(s, content).decisionsLeft).toBe(campaign.season.decisions);
  });

  it("원정이 계절을 넘기면 다음 계절 결정이 2회로 시작한다", () => {
    const s = newGame(1, content);
    s.expeditions = [
      {
        targetKind: "dungeon",
        targetId: "ruinedWatch",
        units: [],
        reserves: [],
        phase: "march",
        weeksLeftInPhase: 1,
        path: ["home", "ruinedWatch"],
        crossedSeason: false,
        weeksOut: 0,
        formation: { cells: {}, reserves: [] },
        home: true,
      },
    ];
    const next = endSeason(s, content);
    expect(next.decisionsLeft).toBe(campaign.season.decisions - 1);
    expect(next.expeditions[0]?.crossedSeason).toBe(true);
    s.expeditions[0]!.phase = "done";
    expect(endSeason(s, content).decisionsLeft).toBe(campaign.season.decisions);
  });
});

describe("공물 정산 (기획서 20.1절)", () => {
  // 출신 보정이 로스터와 시설을 바꾸지 않는 그림자(T37)로 기획서 9장의 시작 그대로 본다.
  it("내역이 log에 남고, 합이 변화량과 같다. 시작 계절 흑자는 100 − 71 = 29", () => {
    const s = newGame(1, content, "shadow");
    const next = endSeason(s, content);
    const added = next.log.filter((e) => e.when.season === 0 && e.when.year === 1);
    const sum = added.reduce((a, e) => a + e.amount, 0);
    expect(sum).toBe(next.tribute - s.tribute);
    expect(sum).toBe(29);
    expect(added.map((e) => e.kind).sort()).toEqual([
      "income.home",
      "upkeep.facilities",
      "upkeep.salary",
      "upkeep.units",
    ]);
  });

  it("여러 계절에 걸쳐서도 내역 합이 변화량과 같고, 최근 4계절분만 남는다", () => {
    let s = newGame(1, content);
    for (let i = 0; i < 6; i += 1) {
      const prev = s;
      s = endSeason(s, content);
      const fresh = s.log.filter(
        (e) => e.when.year === prev.clock.year && e.when.season === prev.clock.season,
      );
      expect(fresh.reduce((a, e) => a + e.amount, 0)).toBe(s.tribute - prev.tribute);
    }
    const seasons = new Set(s.log.map((e) => `${e.when.year}-${e.when.season}`));
    expect(seasons.size).toBe(4);
  });

  it("공물이 음수면 파산이고, 모든 부대 연대가 계절마다 떨어진다", () => {
    const s = newGame(1, content);
    s.tribute = -200;
    const next = endSeason(s, content);
    expect(isBankrupt(next)).toBe(true);
    next.player.units.forEach((u, i) => {
      const before = s.player.units[i]!.cohesion;
      expect(u.cohesion).toBe(Math.max(0, before + campaign.economy.bankruptCohPerSeason));
    });
    const healthy = endSeason(newGame(1, content), content);
    expect(isBankrupt(healthy)).toBe(false);
    healthy.player.units.forEach((u, i) => {
      expect(u.cohesion).toBe(newGame(1, content).player.units[i]!.cohesion);
    });
  });
});

describe("훈련 (기획서 8.1절)", () => {
  it("훈련 방침은 훈련 시설 수 × unitsPerFacility개까지. 그다음은 거부된다", () => {
    let s = newGame(1, content);
    const per = content.campaign.growth.unitsPerFacility;
    expect(drillLimit(s, content)).toBe(s.player.facilities.training * per);
    const units = s.player.units;
    const limit = drillLimit(s, content);
    for (let i = 0; i < limit; i += 1) s = must(setDrill(s, units[i]!.id, "front", content));
    const a = units[0]!;
    const b = units[1]!;
    const c = units[limit]!;
    expect(setDrill(s, c.id, "back", content)).toEqual({ ok: false, error: "drillLimit" });
    // 이미 방침이 있는 부대의 방침을 바꾸거나 거두는 것은 된다.
    s = must(setDrill(s, a.id, "middle", content));
    s = must(setDrill(s, b.id, null, content));
    s = must(setDrill(s, c.id, "back", content));
    expect(setDrill(s, "nope", "back", content)).toEqual({ ok: false, error: "unknownUnit" });
  });

  it("전열 훈련 한 계절: 체력·방어·위협 +3, 연대 +3. 방침 없는 부대는 그대로", () => {
    let s = newGame(1, content);
    const [a, b] = s.player.units;
    s = must(setDrill(s, a!.id, "front", content));
    const next = endSeason(s, content);
    const a2 = next.player.units[0]!;
    for (const st of ["hp", "def", "thr"] as const) {
      expect(a2.stats[st]).toBeCloseTo(a!.stats[st] + WEEKS * campaign.growth.drillStatPerWeek, 10);
    }
    expect(a2.stats.atk).toBe(a!.stats.atk);
    expect(a2.cohesion).toBeCloseTo(a!.cohesion + WEEKS * campaign.growth.drillCohPerWeek, 10);
    expect(next.player.units[1]).toEqual(b);
  });

  it("원정에 나간 주는 훈련하지 않는다", () => {
    let s = newGame(1, content);
    const a = s.player.units[0]!;
    s = must(setDrill(s, a.id, "formation", content));
    s.awayWeeks = { [a.id]: 8 };
    const next = endSeason(s, content);
    const gain = (WEEKS - 8) * campaign.growth.formationCohPerWeek;
    expect(next.player.units[0]!.cohesion).toBeCloseTo(a.cohesion + gain, 10);
    expect(next.awayWeeks).toEqual({});
  });

  it("상한: 창설 능력 40 부대는 65를 넘지 않고, 60을 넘으면 상승이 절반이다", () => {
    const u = unit("shield", 40);
    u.drill = "front";
    const perWeek = campaign.growth.drillStatPerWeek;
    let prev = u.stats.hp;
    for (let w = 0; w < 400; w += 1) {
      trainUnit(u, 1, content);
      const gain = u.stats.hp - prev;
      if (prev >= 65) expect(gain).toBe(0);
      else if (prev >= 60) expect(gain).toBeCloseTo(Math.min(perWeek * 0.5, 65 - prev), 10);
      else expect(gain).toBeCloseTo(perWeek, 10);
      prev = u.stats.hp;
    }
    expect(u.stats.hp).toBe(65);
    expect(u.stats.def).toBe(65);
  });

  it("연대는 100을 넘지 않는다", () => {
    const u = unit("priest", 50, 98);
    u.drill = "formation";
    trainUnit(u, WEEKS, content);
    expect(u.cohesion).toBe(100);
  });

  it("합동 훈련은 같은 레인에 합동 부대가 둘 이상일 때만 그 부대들이 큰다 (Q-010 C, T51)", () => {
    const base = newGame(1, content);
    const cells = base.player.formation.cells as Record<string, string | undefined>;
    const laneOf = (lane: string) =>
      Object.entries(cells)
        .filter(([c, id]) => c.slice(1) === lane && id !== undefined)
        .map(([, id]) => id!);
    const lanes = ["1", "2", "3", "4", "5", "6", "7"];
    const pair = lanes.find((l) => laneOf(l).length >= 2)!;
    const other = lanes.find((l) => l !== pair && laneOf(l).length >= 1)!;
    const [a, b] = laneOf(pair);
    const [c] = laneOf(other);
    const reserve = base.player.units.find((u) => !Object.values(cells).includes(u.id))!;
    const run = (joint: readonly string[]) => {
      const s = structuredClone(base);
      for (const u of s.player.units) {
        u.drill = joint.includes(u.id) ? "joint" : null;
        u.cohesion = 20;
      }
      const next = endSeason(s, content);
      return (id: string) => next.player.units.find((u) => u.id === id)!.cohesion;
    };
    const grown = 20 + WEEKS * campaign.growth.jointCohPerWeek;
    // 같은 레인 둘: 둘 다 큰다.
    const both = run([a!, b!]);
    expect(both(a!)).toBeCloseTo(grown, 10);
    expect(both(b!)).toBeCloseTo(grown, 10);
    // 레인이 다르면 혼자라 아무도 크지 않는다.
    const apart = run([a!, c!]);
    expect(apart(a!)).toBe(20);
    expect(apart(c!)).toBe(20);
    // 예비대(편성 밖)는 레인이 없어 짝이 되지 못한다.
    const withReserve = run([a!, reserve.id]);
    expect(withReserve(a!)).toBe(20);
    expect(withReserve(reserve.id)).toBe(20);
    expect([...jointActive(base)]).toEqual([]);
  });

  it("합동 훈련: 연대 +0.5/주, 주 능력 +0.05/주", () => {
    const u = unit("archer", 50, 20);
    u.drill = "joint";
    trainUnit(u, WEEKS, content);
    expect(u.cohesion).toBeCloseTo(20 + WEEKS * campaign.growth.jointCohPerWeek, 10);
    for (const st of ["atk", "crit", "spd"] as const) {
      expect(u.stats[st]).toBeCloseTo(50 + WEEKS * campaign.growth.jointStatPerWeek, 10);
    }
  });
});

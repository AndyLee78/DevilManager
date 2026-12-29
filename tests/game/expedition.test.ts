import { describe, expect, it } from "vitest";
import { loadContent } from "@content/load";
import { finishBattle, isFinished, stepRound } from "@engine/battle/simulate";
import type { BattleResult, EndReason, Side } from "@engine/battle/types";
import {
  advanceWeek,
  declareExpedition,
  pathWeeks,
  resolveExpeditionBattle,
  shortestPath,
  startExpeditionBattle,
  type ExpeditionTarget,
} from "@game/expedition";
import { atRank } from "@game/levels";
import { isAdjacent } from "@game/territory";
import { newGame as freshGame } from "@game/newGame";
import { endSeason } from "@game/season";
import type { Result } from "@game/result";
import type { GameState } from "@game/types";

/** 2단계 T19: 원정. 기획서 4.3절. */

const content = loadContent();

/** 3단계 T28: 새 게임은 잔불이다. 왕국에 원정할 때만 흉마귀로 올려 둔다(잔불은 던전만). */
function newGame(seed: number, c: typeof content) {
  return freshGame(seed, c);
}
const perUnitWeek = content.campaign.economy.expeditionPerUnitWeek;
const aftermath = content.campaign.battleAftermath;

function must(r: Result<GameState>): GameState {
  if (!r.ok) throw new Error(r.error);
  return r.state;
}

function sortie(s: GameState) {
  return {
    units: Object.values(s.player.formation.cells) as string[],
    reserves: [...s.player.formation.reserves],
  };
}

/**
 * 3단계 T32: 본거지와 이어지지 않은 kron은 bern이 영지여야 칠 수 있다(기획서 10.3절 인접).
 * 길 계산을 보는 테스트라 bern을 속국으로 놓아 둔다.
 */
/**
 * 본거지와 이어지지 않은 왕국(크론, 3단계 T32 · 5단계 T50의 바깥 왕국)은 길 하나로 이어진 이웃 왕국을
 * 속국으로 두어 닿게 한다. 중견국은 악마부터 칠 수 있다.
 */
function reach(s0: GameState, id: string): GameState {
  if (isAdjacent(s0, id, content)) return s0;
  const s = structuredClone(s0);
  const kingdoms = new Set(content.kingdoms.map((k) => k.id));
  for (const e of content.map.edges) {
    const other = e.a === id ? e.b : e.b === id ? e.a : undefined;
    if (other === undefined || !kingdoms.has(other)) continue;
    s.territories[other] = {
      kingdomId: other,
      status: "vassal",
      since: { ...s.clock },
      garrison: [],
    };
  }
  return s;
}

function declare(s0: GameState, target: ExpeditionTarget): GameState {
  let s = target.kind === "kingdom" ? reach(s0, target.id) : s0;
  const size = content.kingdoms.find((k) => k.id === target.id)?.size;
  if (size === "middle" && s.lord.rank !== "demon") s = atRank(s, "demon", content);
  if (target.kind === "kingdom" && s.lord.rank === "ember") s = atRank(s, "fiend", content);
  const { units, reserves } = sortie(s);
  return must(declareExpedition(s, target, units, reserves, content));
}

/** 도착(battle)할 때까지 계속. */
function marchToBattle(s: GameState): GameState {
  let cur = s;
  while (cur.expeditions[0]!.phase !== "battle") cur = must(advanceWeek(cur, "continue", content));
  return cur;
}

function untilDone(s: GameState): GameState {
  let cur = s;
  while (cur.expeditions[0]!.phase !== "done") cur = must(advanceWeek(cur, "continue", content));
  return cur;
}

function fight(s: GameState): { state: GameState; result: BattleResult } {
  const session = startExpeditionBattle(s, content);
  while (!isFinished(session)) stepRound(session, {});
  const result = finishBattle(session);
  return { state: must(resolveExpeditionBattle(s, result, content)), result };
}

function fakeResult(winner: Side, reason: EndReason): BattleResult {
  return {
    winner,
    reason,
    endRound: 3,
    duels: [],
    survivors: { a: 5, b: 5 },
    outUnits: { a: [], b: [] },
    fielded: { a: [], b: [] },
    stood: { a: [], b: [] },
    fallenGenerals: [],
    events: [],
  };
}

function upkeepTotal(s: GameState): number {
  return s.log.filter((e) => e.kind === "expedition.upkeep").reduce((a, e) => a + e.amount, 0);
}

// 강국은 대악마부터라 5단계에서는 선포할 수 없다(T50). 거부는 levels 테스트가 본다.
const majors = new Set(content.kingdoms.filter((k) => k.size === "major").map((k) => k.id));
const targets: ExpeditionTarget[] = content.map.nodes
  .filter((n) => (n.kind === "kingdom" && !majors.has(n.id)) || n.kind === "dungeon")
  // 시련 던전은 악마부터다(T147). trial.test.ts가 본다.
  .filter((n) => content.dungeons.find((d) => d.id === n.id)?.kind !== "trial")
  .map((n) => ({ kind: n.kind as "kingdom" | "dungeon", id: n.id }));

describe("원정 (작업 지시서 T19)", () => {
  it("경로는 주수가 가장 짧은 길이다", () => {
    expect(shortestPath("kron", content)).toEqual({ path: ["home", "bern", "kron"], weeks: 3 });
    expect(shortestPath("kronCanal", content)).toEqual({
      path: ["home", "bern", "kronCanal"],
      weeks: 2,
    });
    expect(shortestPath("edel", content)?.weeks).toBe(2);
  });

  for (const target of targets) {
    it(`${target.id}: 선포부터 회군까지 끝까지 진행한다`, () => {
      const s0 = newGame(7, content);
      let s = declare(s0, target);
      expect(s.decisionsLeft).toBe(s0.decisionsLeft - 1);
      expect(s.expeditions[0]!.phase).toBe("gather");
      s = marchToBattle(s);
      const route = pathWeeks(s.expeditions[0]!.path, content);
      expect(s.expeditions[0]!.weeksOut).toBe(1 + route);
      const fought = fight(s);
      s = fought.state;
      expect(s.expeditions[0]!.result).toEqual({
        won: fought.result.winner === "a",
        reason: fought.result.reason,
      });
      expect(s.battleHistory.at(-1)).toMatchObject({ kingdomId: target.id });
      s = untilDone(s);
      expect(s.expeditions[0]!.phase).toBe("done");
      expect(s.expeditions[0]!.weeksOut).toBe(1 + 2 * route);
      // 원정 유지비 = 출전 부대 수 × 0.5 × 주 수.
      expect(upkeepTotal(s)).toBeCloseTo(-11 * perUnitWeek * s.expeditions[0]!.weeksOut, 10);
      // 출전 부대와 예비대는 그만큼 훈련에서 빠진다.
      for (const id of [...sortie(s0).units, ...sortie(s0).reserves]) {
        expect(s.awayWeeks[id]).toBe(s.expeditions[0]!.weeksOut);
      }
    });
  }

  it("적은 왕국의 실제 편성으로 싸운다", () => {
    const s = marchToBattle(declare(newGame(3, content), { kind: "kingdom", id: "bern" }));
    const session = startExpeditionBattle(s, content);
    const k = s.kingdoms.bern!;
    const bIds = session.units.filter((u) => u.side === "b").map((u) => u.id);
    expect(new Set(bIds)).toEqual(new Set(Object.values(k.formation.cells)));
    const aIds = session.units.filter((u) => u.side === "a").map((u) => u.id);
    expect(new Set(aIds)).toEqual(new Set(s.expeditions[0]!.units));
  });

  it("던전은 우두머리가 있는 고정 편성이다", () => {
    const s = marchToBattle(declare(newGame(3, content), { kind: "dungeon", id: "ruinedWatch" }));
    const session = startExpeditionBattle(s, content);
    expect(session.input.b.bossUnitId).toBe("ruinedWatch:F4");
  });

  it("회군하면 전투 없이 돌아오고, 확인 정찰 사진은 남는다", () => {
    let s = marchToBattle(declare(newGame(5, content), { kind: "kingdom", id: "edel" }));
    const before = s.tribute;
    s = must(advanceWeek(s, "confirmScout", content));
    expect(s.expeditions[0]!.phase).toBe("battle");
    expect(s.intel.edel?.takenLevel).toBe(3);
    expect(s.tribute).toBeCloseTo(before - content.campaign.intel.confirm.cost - 11 * perUnitWeek);
    s = must(advanceWeek(s, "retreat", content));
    expect(s.expeditions[0]!.phase).toBe("return");
    s = untilDone(s);
    expect(s.expeditions[0]!.result).toBeUndefined();
    expect(s.battleHistory).toHaveLength(0);
    expect(s.intel.edel?.takenLevel).toBe(3);
    // 집결 1 + 이동 2 + 확인 1 + 회군 2.
    expect(s.expeditions[0]!.weeksOut).toBe(6);
  });

  it("확인 정찰 사진은 그 주 끝에 찍혀, 같은 주의 원정 낡음을 맞지 않는다", () => {
    // 베른: 집결 1 + 이동 1 = 2주. 확인 정찰 주가 3주째라 원정 낡음(3주마다)과 겹친다.
    let s = marchToBattle(declare(newGame(5, content), { kind: "kingdom", id: "bern" }));
    expect(s.expeditions[0]!.weeksOut).toBe(2);
    s = must(advanceWeek(s, "confirmScout", content));
    expect(s.expeditions[0]!.weeksOut).toBe(3);
    expect(s.intel.bern).toMatchObject({ takenLevel: 3, takenAt: s.clock });
    if (!s.intel.bern!.detected) expect(s.intel.bern!.level).toBe(3);
  });

  it("이동 중 회군은 간 만큼만 돌아오고, 집결 중 회군은 바로 끝난다", () => {
    const s = declare(newGame(5, content), { kind: "kingdom", id: "kron" });
    const gathered = must(advanceWeek(s, "retreat", content));
    expect(gathered.expeditions[0]!.phase).toBe("done");
    expect(gathered.expeditions[0]!.weeksOut).toBe(0);

    let m = must(advanceWeek(s, "continue", content)); // 집결
    m = must(advanceWeek(m, "continue", content)); // 이동 1주
    m = must(advanceWeek(m, "retreat", content)); // 회군 1주
    expect(m.expeditions[0]!.phase).toBe("done");
    expect(m.expeditions[0]!.weeksOut).toBe(3);
  });

  it("계절을 넘는 원정은 다음 계절 결정을 1회 줄인다", () => {
    const s0 = newGame(9, content);
    s0.clock.week = 10;
    let s = declare(s0, { kind: "kingdom", id: "edel" });
    s = must(advanceWeek(s, "continue", content)); // 10주: 집결
    expect(s.clock.week).toBe(11);
    s = must(advanceWeek(s, "continue", content)); // 11주: 이동, 계절 끝
    expect(s.clock).toEqual({ year: 1, season: 1, week: 0 });
    expect(s.expeditions[0]!.crossedSeason).toBe(true);
    expect(s.decisionsLeft).toBe(content.campaign.season.decisions - 1);
    expect(s.expeditions[0]!.phase).toBe("march");
  });

  it("계절 안에 끝나는 원정은 결정 수를 줄이지 않는다", () => {
    let s = declare(newGame(9, content), { kind: "dungeon", id: "ruinedWatch" });
    s = marchToBattle(s);
    s = must(advanceWeek(s, "retreat", content));
    s = untilDone(s);
    expect(s.expeditions[0]!.crossedSeason).toBe(false);
    expect(s.clock.season).toBe(0);
  });

  it("전투 뒤 연대: 승리 +4, 예비대 +2, 진 왕국 출전 부대 +1", () => {
    const s = marchToBattle(declare(newGame(11, content), { kind: "kingdom", id: "bern" }));
    const r = must(resolveExpeditionBattle(s, fakeResult("a", "frontLanes"), content));
    const exp = s.expeditions[0]!;
    for (const u of s.player.units) {
      const after = r.player.units.find((x) => x.id === u.id)!.cohesion;
      const delta = exp.units.includes(u.id)
        ? aftermath.winCoh
        : exp.reserves.includes(u.id)
          ? aftermath.reserveWinCoh
          : 0;
      expect(after).toBeCloseTo(Math.min(100, u.cohesion + delta), 10);
    }
    const k = s.kingdoms.bern!;
    const fielded = new Set(Object.values(k.formation.cells));
    for (const u of k.units) {
      const after = r.kingdoms.bern!.units.find((x) => x.id === u.id)!.cohesion;
      const delta = fielded.has(u.id) ? aftermath.lossCoh : 0;
      expect(after).toBeCloseTo(u.cohesion + delta, 10);
    }
  });

  it("패주로 지면 출전 부대 −5, 이긴 왕국 출전 부대 +4", () => {
    const s = marchToBattle(declare(newGame(11, content), { kind: "kingdom", id: "bern" }));
    const r = must(resolveExpeditionBattle(s, fakeResult("b", "rout"), content));
    const exp = s.expeditions[0]!;
    for (const u of s.player.units) {
      const after = r.player.units.find((x) => x.id === u.id)!.cohesion;
      const delta = exp.units.includes(u.id) ? aftermath.routCoh : 0;
      expect(after).toBeCloseTo(Math.max(0, u.cohesion + delta), 10);
    }
    const k = s.kingdoms.bern!;
    const fielded = new Set(Object.values(k.formation.cells));
    for (const u of k.units.filter((x) => fielded.has(x.id))) {
      const after = r.kingdoms.bern!.units.find((x) => x.id === u.id)!.cohesion;
      expect(after).toBeCloseTo(Math.min(100, u.cohesion + aftermath.winCoh), 10);
    }
    expect(r.expeditions[0]!.result).toEqual({ won: false, reason: "rout" });
    expect(r.tribute).toBe(s.tribute);
  });

  it("왕국 야전 승리는 생산 1계절분의 배상이고, 같은 계절에 다시 원정할 수 없다", () => {
    const s = marchToBattle(declare(newGame(13, content), { kind: "kingdom", id: "bern" }));
    const r = must(resolveExpeditionBattle(s, fakeResult("a", "rout"), content));
    const production = content.kingdoms.find((k) => k.id === "bern")!.production;
    expect(r.tribute).toBe(s.tribute + production);
    expect(r.log.at(-1)).toMatchObject({ kind: "reward.kingdom", amount: production });
    const done = untilDone(r);
    const { units, reserves } = sortie(done);
    const again = declareExpedition(
      done,
      { kind: "kingdom", id: "bern" },
      units,
      reserves,
      content,
    );
    expect(again).toEqual({ ok: false, error: "sameSeasonKingdom" });
    // 다른 왕국은 된다.
    expect(
      declareExpedition(done, { kind: "kingdom", id: "edel" }, units, reserves, content).ok,
    ).toBe(true);
  });

  it("던전 보상은 계절당 한 번이다", () => {
    const reward = content.dungeons.find((d) => d.id === "jackalDen")!.reward.tribute;
    let s = marchToBattle(declare(newGame(15, content), { kind: "dungeon", id: "jackalDen" }));
    s = must(resolveExpeditionBattle(s, fakeResult("a", "bossDown"), content));
    expect(s.log.at(-1)).toMatchObject({ kind: "reward.dungeon", amount: reward });
    s = untilDone(s);
    s = marchToBattle(declare(s, { kind: "dungeon", id: "jackalDen" }));
    const t = s.tribute;
    s = must(resolveExpeditionBattle(s, fakeResult("a", "bossDown"), content));
    expect(s.tribute).toBe(t);
    expect(s.dungeons.jackalDen!.lastRewardAt).toMatchObject({ year: 1, season: 0 });
  });

  it("보급로 던전 승리는 대상 왕국의 이번 계절 끝 처리(다음 계절 성장·충원)를 반감한다", () => {
    let s = marchToBattle(declare(newGame(17, content), { kind: "dungeon", id: "kronCanal" }));
    s = must(resolveExpeditionBattle(s, fakeResult("a", "bossDown"), content));
    expect(s.kingdoms.kron!.supplyCutUntil).toEqual(s.clock);
    // 지면 끊기지 않는다.
    let l = marchToBattle(declare(newGame(17, content), { kind: "dungeon", id: "kronCanal" }));
    l = must(resolveExpeditionBattle(l, fakeResult("b", "rout"), content));
    expect(l.kingdoms.kron!.supplyCutUntil).toBeUndefined();
  });

  it("battleHistory는 최근 10개만 둔다", () => {
    let s = newGame(19, content);
    s.battleHistory = Array.from({ length: 10 }, (_, i) => ({
      kingdomId: "edel",
      tactic: "wedge" as const,
      won: false,
      when: { year: 0, season: 0, week: i },
    }));
    s = marchToBattle(declare(s, { kind: "dungeon", id: "ruinedWatch" }));
    s = must(resolveExpeditionBattle(s, fakeResult("a", "bossDown"), content));
    expect(s.battleHistory).toHaveLength(10);
    expect(s.battleHistory.at(-1)).toMatchObject({ kingdomId: "ruinedWatch", tactic: "bulwark" });
  });

  it("잘못된 명령은 거부한다", () => {
    const s0 = atRank(newGame(21, content), "fiend", content);
    const { units, reserves } = sortie(s0);
    const k: ExpeditionTarget = { kind: "kingdom", id: "edel" };
    expect(declareExpedition(s0, k, units.slice(1), reserves, content)).toEqual({
      ok: false,
      error: "sortieCount",
    });
    expect(
      declareExpedition(s0, { kind: "kingdom", id: "home" }, units, reserves, content),
    ).toEqual({ ok: false, error: "unknownTarget" });
    expect(
      declareExpedition(s0, { kind: "dungeon", id: "edel" }, units, reserves, content).ok,
    ).toBe(false);
    expect(declareExpedition(s0, k, [...units.slice(1), "nope"], reserves, content)).toEqual({
      ok: false,
      error: "unknownUnit",
    });
    expect(declareExpedition(s0, k, units, [units[0]!], content)).toEqual({
      ok: false,
      error: "duplicateUnit",
    });
    expect(declareExpedition({ ...s0, decisionsLeft: 0 }, k, units, reserves, content)).toEqual({
      ok: false,
      error: "noDecisionsLeft",
    });
    expect(advanceWeek(s0, "continue", content)).toEqual({ ok: false, error: "noExpedition" });

    const s = declare(s0, k);
    expect(declareExpedition(s, k, units, reserves, content)).toEqual({
      ok: false,
      error: "expeditionBusy",
    });
    expect(advanceWeek(s, "confirmScout", content)).toEqual({ ok: false, error: "notArrived" });
    expect(resolveExpeditionBattle(s, fakeResult("a", "rout"), content).ok).toBe(false);
    const arrived = marchToBattle(s);
    expect(advanceWeek(arrived, "continue", content)).toEqual({
      ok: false,
      error: "battlePending",
    });
    expect(advanceWeek({ ...arrived, tribute: 0 }, "confirmScout", content)).toEqual({
      ok: false,
      error: "notEnoughTribute",
    });

    const d = marchToBattle(declare(newGame(21, content), { kind: "dungeon", id: "ruinedWatch" }));
    expect(advanceWeek(d, "confirmScout", content)).toEqual({
      ok: false,
      error: "confirmNotKingdom",
    });
    expect(() => startExpeditionBattle(s, content)).toThrow();
  });

  it("입력 상태를 바꾸지 않고, 같은 입력이면 같은 결과다", () => {
    const s0 = newGame(23, content);
    const snap = JSON.stringify(s0);
    const run = () =>
      untilDone(fight(marchToBattle(declare(s0, { kind: "kingdom", id: "kron" }))).state);
    const r1 = run();
    const r2 = run();
    expect(JSON.stringify(s0)).toBe(snap);
    expect(r2).toEqual(r1);
  });
});

describe("끝난 원정의 정리", () => {
  it("끝난 원정은 그 계절에는 남고, 계절이 끝나면 지워진다", () => {
    let s = declare(newGame(1, content), { kind: "dungeon", id: content.dungeons[0]!.id });
    s = untilDone(fight(marchToBattle(s)).state);
    expect(s.expeditions[0]!.phase).toBe("done");
    expect(s.expeditions[0]!.result).toBeDefined();
    const next = endSeason(s, content);
    expect(next.expeditions).toEqual([]);
  });

  it("계절을 넘기는 원정은 지우지 않는다", () => {
    const s = declare(newGame(1, content), { kind: "dungeon", id: content.dungeons[0]!.id });
    const next = endSeason(s, content);
    expect(next.expeditions).toHaveLength(1);
    expect(next.expeditions[0]!.crossedSeason).toBe(true);
  });
});

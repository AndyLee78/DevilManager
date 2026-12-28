import { describe, expect, it } from "vitest";
import { loadContent } from "@content/load";
import type { BattleResult } from "@engine/battle/types";
import {
  advanceWeek,
  declareExpedition,
  defaultSortie,
  resolveExpeditionBattle,
} from "@game/expedition";
import { finaleBlocked, independentKingdoms, isFinale, lastKingdom } from "@game/finale";
import { mapView } from "@game/forecast";
import { currentGoal } from "@game/guide";
import { atRank, rankDef } from "@game/levels";
import { newGame } from "@game/newGame";
import type { Result } from "@game/result";
import { applyDecision, endSeason } from "@game/season";
import type { GameState, RankId } from "@game/types";

/** 최종전이 열리는 규칙(T107, 기획서 21장, Q-048). */

const content = loadContent();
/** 본거지에서 바로 닿는 두 왕국. */
const A = "edel";
const B = "bern";

function must(r: Result<GameState>): GameState {
  if (!r.ok) throw new Error(r.error);
  return r.state;
}

/** left만 독립으로 남긴 판. 원정을 여럿 낼 만큼 부대를 늘린다. */
function world(rank: RankId, ...left: string[]): GameState {
  const s = atRank(newGame(3, content), rank, content);
  delete s.prologue;
  s.tribute = 10_000;
  const base = [...s.player.units];
  for (const tag of ["x", "y"]) {
    for (const u of base) {
      const c = structuredClone(u);
      c.id = `${tag}-${u.id}`;
      delete c.generalId;
      c.drill = null;
      s.player.units.push(c);
    }
  }
  for (const k of content.kingdoms) {
    if (!left.includes(k.id)) {
      s.territories[k.id] = {
        kingdomId: k.id,
        status: "ruined",
        since: { ...s.clock },
        garrison: [],
      };
    }
  }
  return s;
}

function declare(s: GameState, id: string): Result<GameState> {
  const sortie = defaultSortie(s, content)!;
  return declareExpedition(s, { kind: "kingdom", id }, sortie.units, sortie.reserves, content);
}

const locked = (s: GameState, id: string) =>
  mapView(s, content).nodes.find((n) => n.id === id)!.locked;
const refused = { ok: false, error: "finaleRankTooLow" };

const LOST: BattleResult = {
  winner: "b",
  reason: "rout",
  endRound: 4,
  duels: [],
  survivors: { a: 0, b: 11 },
  outUnits: { a: [], b: [] },
  fielded: { a: [], b: [] },
  stood: { a: [], b: [] },
  fallenGenerals: [],
  events: [],
};

describe("마지막 왕국", () => {
  it("독립 왕국이 둘이면 없고, 하나면 그 왕국이고, 없으면 없다", () => {
    expect(lastKingdom(world("overlord", A, B), content)).toBeUndefined();
    expect(lastKingdom(world("overlord", A), content)).toBe(A);
    expect(lastKingdom(world("overlord"), content)).toBeUndefined();
    expect(independentKingdoms(world("demon", A, B), content).sort()).toEqual([B, A].sort());
  });

  it("마왕일 때만 최종전이다", () => {
    expect(isFinale(world("greatDemon", A), A, content)).toBe(false);
    expect(isFinale(world("overlord", A), A, content)).toBe(true);
    expect(isFinale(world("overlord", A, B), A, content)).toBe(false);
  });

  it("주둔 전투를 기다리는 속국은 아직 속국이고, 독립하면 최종전이 아니게 된다", () => {
    const s = world("overlord", A);
    s.territories[B] = { ...s.territories[B]!, status: "vassal", unrest: 90, tax: 0.5 };
    s.rebellions = [{ kingdomId: B, formation: null }];
    expect(isFinale(s, A, content)).toBe(true);
    s.rebellions = [];
    const out = must(declare(s, A));
    expect(isFinale(out, A, content)).toBe(true);
    delete out.territories[B];
    expect(isFinale(out, A, content)).toBe(false);
    // 나가 있던 원정은 그대로 이어진다.
    expect(advanceWeek(out, "continue", content).ok).toBe(true);
  });
});

describe("마지막 왕국 선포", () => {
  it("마왕 전에는 거부하고, 마왕이면 된다. 지도도 같은 까닭으로 막는다", () => {
    for (const rank of ["demon", "archdemon", "greatDemon"] as const) {
      const s = world(rank, A);
      expect(declare(s, A)).toEqual(refused);
      expect(locked(s, A)).toBe("finaleRankTooLow");
    }
    const king = world("overlord", A);
    expect(declare(king, A).ok).toBe(true);
    expect(locked(king, A)).toBeUndefined();
  });

  it("독립 왕국이 둘이면 마왕 전에도 하나는 칠 수 있다", () => {
    const s = world("greatDemon", A, B);
    expect(declare(s, A).ok).toBe(true);
    expect(declare(s, B).ok).toBe(true);
  });

  it("원정 둘로 마지막 왕국까지 마왕 전에 칠 수 없다", () => {
    const one = must(declare(world("greatDemon", A, B), A));
    expect(finaleBlocked(one, B, content)).toBe(true);
    expect(declare(one, B)).toEqual(refused);
    expect(locked(one, B)).toBe("finaleRankTooLow");
    // 이미 나간 원정의 대상은 막힌 곳으로 보이지 않는다.
    expect(locked(one, A)).toBeUndefined();
    // 셋이 남았으면 둘까지 나갈 수 있다.
    expect(declare(must(declare(world("greatDemon", A, B, "arden"), A)), B).ok).toBe(true);
    // 마왕은 둘 다 칠 수 있다.
    expect(declare(must(declare(world("overlord", A, B), A)), B).ok).toBe(true);
  });

  it("막혀 있어도 정찰은 된다", () => {
    const r = applyDecision(
      world("greatDemon", A),
      { kind: "scout", kingdomId: A, mode: "scout" },
      content,
    );
    expect(r.ok).toBe(true);
  });

  it("져도 끝나지 않고, 다음 계절에 다시 선포할 수 있다", () => {
    let s = must(declare(world("overlord", A), A));
    while (s.expeditions[0]!.phase !== "battle") s = must(advanceWeek(s, "continue", content));
    s = must(resolveExpeditionBattle(s, LOST, content));
    while (s.expeditions.some((e) => e.phase !== "done")) {
      s = must(advanceWeek(s, "continue", content));
    }
    expect(declare(s, A)).toEqual({ ok: false, error: "sameSeasonKingdom" });
    s = endSeason(s, content);
    s.rebellions = [];
    expect(lastKingdom(s, content)).toBe(A);
    expect(declare(s, A).ok).toBe(true);
  });
});

describe("지금 목표 줄", () => {
  it("마왕 전에는 남은 레벨을, 마왕이면 최종전을 말한다", () => {
    const wait = world("greatDemon", A);
    expect(currentGoal(wait, content)).toEqual({
      key: "goal.finaleWait",
      params: { level: wait.lord.level, need: rankDef("overlord", content).level },
      kingdomId: A,
    });
    expect(currentGoal(world("overlord", A), content)).toEqual({
      key: "goal.finale",
      params: {},
      kingdomId: A,
    });
    expect(currentGoal(world("overlord", A, B), content).key).toBe("goal.demonMore");
    expect(currentGoal(world("overlord"), content).key).toBe("goal.demonDone");
  });
});

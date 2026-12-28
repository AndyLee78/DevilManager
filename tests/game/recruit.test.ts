import { describe, expect, it } from "vitest";
import { loadContent } from "@content/load";
import type { BattleResult, Side } from "@engine/battle/types";
import { advanceWeek, declareExpedition, resolveExpeditionBattle } from "@game/expedition";
import { atRank } from "@game/levels";
import { newGame } from "@game/newGame";
import type { Result } from "@game/result";
import { parseSave, serializeGame } from "@game/save";
import { endSeason } from "@game/season";
import type { GameState } from "@game/types";

/** 5단계 T55: 왕국의 충원(Q-012)과 보급로. 기획서 7.2절, 10.2절 2번, 14장. */

const content = loadContent();
const ai = content.campaign.kingdomAi;
const K = "edel";

function must(r: Result<GameState>): GameState {
  if (!r.ok) throw new Error(r.error);
  return r.state;
}

function fake(winner: Side, out: Record<Side, string[]> = { a: [], b: [] }): BattleResult {
  return {
    winner,
    reason: "rout",
    endRound: 4,
    duels: [],
    survivors: { a: 11, b: 11 },
    outUnits: out,
    fielded: { a: [], b: [] },
    stood: { a: [], b: [] },
    fallenGenerals: [],
    events: [],
  };
}

function cohesionOf(s: GameState, id: string): number {
  return s.kingdoms[K]!.units.find((u) => u.id === id)!.cohesion;
}

describe("왕국의 충원 (작업 지시서 T55, Q-012)", () => {
  it("패주 부대는 다음 계절 끝에 연대가 신병 연대 쪽으로 25% 끌리고, 대기에서 빠진다", () => {
    const base = newGame(3, content);
    const ids = base.kingdoms[K]!.units.slice(0, 2).map((u) => u.id);
    const s = structuredClone(base);
    s.kingdoms[K]!.routed = [...ids];
    const plain = endSeason(base, content);
    const next = endSeason(s, content);
    expect(ai.recruitPull).toBe(0.25);
    for (const id of ids) {
      const g = cohesionOf(plain, id);
      expect(cohesionOf(next, id)).toBeCloseTo(g + (ai.recruitCohesion - g) * ai.recruitPull);
    }
    // 패주하지 않은 부대는 그대로다.
    const other = base.kingdoms[K]!.units[5]!.id;
    expect(cohesionOf(next, other)).toBe(cohesionOf(plain, other));
    expect(next.kingdoms[K]!.routed).toBeUndefined();
  });

  it("보급로가 끊긴 계절은 패주 부대의 앞 절반(올림)만 충원하고, 나머지는 다음 계절에 한다", () => {
    const base = newGame(3, content);
    const ids = base.kingdoms[K]!.units.slice(0, 3).map((u) => u.id);
    const s = structuredClone(base);
    s.kingdoms[K]!.routed = [...ids];
    s.kingdoms[K]!.supplyCutUntil = { ...s.clock };
    const cut = structuredClone(base);
    cut.kingdoms[K]!.supplyCutUntil = { ...cut.clock };
    const plain = endSeason(cut, content);
    const one = endSeason(s, content);
    for (const id of ids.slice(0, 2)) {
      const g = cohesionOf(plain, id);
      expect(cohesionOf(one, id)).toBeCloseTo(g + (ai.recruitCohesion - g) * ai.recruitPull);
    }
    expect(cohesionOf(one, ids[2]!)).toBe(cohesionOf(plain, ids[2]!));
    expect(one.kingdoms[K]!.routed).toEqual([ids[2]]);
    // 대기 칸은 저장된다.
    expect(must(parseSave(serializeGame(one), content)).kingdoms[K]!.routed).toEqual([ids[2]]);
    // 다음 계절(끊기지 않음)에 남은 부대를 충원한다.
    const quiet = structuredClone(one);
    delete quiet.kingdoms[K]!.routed;
    const g = cohesionOf(endSeason(quiet, content), ids[2]!);
    const two = endSeason(one, content);
    expect(two.kingdoms[K]!.routed).toBeUndefined();
    expect(cohesionOf(two, ids[2]!)).toBeCloseTo(g + (ai.recruitCohesion - g) * ai.recruitPull);
  });

  it("야전에서 이탈한 왕국 부대가 충원 대기에 오른다(공성은 아니다)", () => {
    let s = atRank(newGame(3, content), "demon", content);
    const cells = Object.values(s.player.formation.cells) as string[];
    s = must(
      declareExpedition(s, { kind: "kingdom", id: K }, cells, s.player.formation.reserves, content),
    );
    while (s.expeditions[0]!.phase !== "battle") s = must(advanceWeek(s, "continue", content));
    const out = s.kingdoms[K]!.units.slice(0, 3).map((u) => u.id);
    s = must(
      resolveExpeditionBattle(s, fake("a", { a: [cells[0]!], b: [...out, "nope"] }), content),
    );
    expect(s.kingdoms[K]!.routed).toEqual(out);
    // 공성에서 이탈한 부대는 오르지 않는다.
    s = must(advanceWeek(s, "continue", content));
    expect(s.expeditions[0]!.phase).toBe("siege");
    const more = s.kingdoms[K]!.units.slice(5, 7).map((u) => u.id);
    s = must(resolveExpeditionBattle(s, fake("a", { a: [], b: more }), content));
    expect(s.kingdoms[K]!.routed).toEqual(out);
  });
});

describe("보급로 던전 (작업 지시서 T55)", () => {
  for (const [dungeon, kingdom] of [
    ["saelSeaRoad", "sael"],
    ["meridanCaravan", "meridan"],
  ] as const) {
    it(`${dungeon}: 선포하고 깨면 ${kingdom}의 보급로가 이번 계절 끊긴다`, () => {
      let s = atRank(newGame(4, content), "fiend", content);
      // 메리단 대상로는 베른을 거친다. 베른을 속국으로 둔다.
      s.territories.bern = {
        kingdomId: "bern",
        status: "vassal",
        since: { ...s.clock },
        garrison: [],
        unrest: 0,
        tax: 0.5,
      };
      const def = content.dungeons.find((d) => d.id === dungeon)!;
      expect(def.kind).toBe("supply");
      expect(def.targetKingdom).toBe(kingdom);
      const cells = Object.values(s.player.formation.cells) as string[];
      s = must(
        declareExpedition(
          s,
          { kind: "dungeon", id: dungeon },
          cells,
          s.player.formation.reserves,
          content,
        ),
      );
      for (let i = 0; i < 20 && s.expeditions[0]!.phase !== "battle"; i += 1) {
        s = must(advanceWeek(s, "continue", content));
      }
      expect(s.expeditions[0]!.phase).toBe("battle");
      s = must(resolveExpeditionBattle(s, fake("a"), content));
      expect(s.kingdoms[kingdom]!.supplyCutUntil).toEqual({
        year: s.clock.year,
        season: s.clock.season,
        week: s.clock.week,
      });
    });
  }
});

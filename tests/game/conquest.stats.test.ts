import { describe, expect, it } from "vitest";
import { loadContent } from "@content/load";
import { createRng } from "@engine/rng";
import { conquer, generalFate, type GeneralFate } from "@game/conquest";
import { atRank } from "@game/levels";
import { newGame } from "@game/newGame";
import type { GameState } from "@game/types";

/** 3단계 T32 완료 기준: 장군 운명 비율 통계(±2%p). 기획서 18.1절 4번. */

const content = loadContent();
const fate = content.campaign.conquest.generalFate;
const TOL = 0.02;

describe("장군 운명 비율 (통계)", () => {
  it("운명 판정 하나하나: 투항 30%, 망명 40%, 소멸 30% ± 2%p", () => {
    const rng = createRng(20261206);
    const n = 40_000;
    const count: Record<GeneralFate, number> = { surrender: 0, exile: 0, vanish: 0 };
    for (let i = 0; i < n; i += 1) count[generalFate(rng.next(), content)] += 1;
    expect(Math.abs(count.surrender / n - fate.surrender)).toBeLessThan(TOL);
    expect(Math.abs(count.exile / n - fate.exile)).toBeLessThan(TOL);
    expect(Math.abs(count.vanish / n - fate.vanish)).toBeLessThan(TOL);
  });

  it("멸망 처리 전체: 왕국 장군의 30% ± 2%p가 투항한다", () => {
    const TARGET = "edel";
    let surrendered = 0;
    let total = 0;
    for (let seed = 1; seed <= 400; seed += 1) {
      const s: GameState = atRank(newGame(seed, content), "demon", content);
      const g0 = s.kingdoms[TARGET]!.generals[0]!;
      s.kingdoms[TARGET]!.generals = Array.from({ length: 25 }, (_, i) => ({
        ...g0,
        id: `${TARGET}-g${i + 1}`,
      }));
      s.clock = { year: 1 + (seed % 7), season: (seed % 4) as 0 | 1 | 2 | 3, week: seed % 12 };
      s.expeditions = [
        {
          targetKind: "kingdom",
          targetId: TARGET,
          units: [],
          reserves: [],
          phase: "conquest",
          weeksLeftInPhase: 0,
          path: ["home", TARGET],
          crossedSeason: false,
          weeksOut: 0,
          formation: { cells: {}, reserves: [] },
          home: true,
        },
      ];
      const before = s.player.generals.length;
      const r = conquer(s, "ruin", content);
      if (!r.ok) throw new Error(r.error);
      surrendered += r.state.player.generals.length - before;
      total += 25;
    }
    expect(Math.abs(surrendered / total - fate.surrender)).toBeLessThan(TOL);
  });
});

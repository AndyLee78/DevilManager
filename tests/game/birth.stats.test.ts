import { describe, expect, it } from "vitest";
import { loadContent } from "@content/load";
import { compatibility } from "@game/compat";
import { takeCoupleTime } from "@game/coupleTime";
import { newGame } from "@game/newGame";
import type { FamilyMember, TraitId } from "@game/types";

/** 출생 확률 통계. 부부 상성 등급별 ±1.5%p(기획서 16장 표, 2026-12-07 개정). */

const content = loadContent();

function spouse(affinity: number): FamilyMember {
  const v = 50;
  return {
    id: "edel-r9",
    kingdomId: "edel",
    age: 22,
    profile: {
      name: "배우자",
      traits: ["fortress"],
      aura: "finance",
      stats: { hp: v, def: v, thr: v, atk: v, crit: v, mind: v, spd: v, sup: v },
      lead: v,
      neg: v,
    },
    affinity,
    joinedBy: "courtship",
    joinedAt: { year: 0, season: 0, week: 0 },
    marriedAt: { year: 0, season: 0, week: 0 },
  };
}

describe("가문 출생 (통계)", () => {
  // 2026-12-07 개정: 부부의 시간 1회의 출생 확률은 부부 상성이 정한다(기획서 16장 표).
  // 상성: 군주(잿불, 창성)와 같은 특성이면 높음, 다른 특성이면 보통, 원한이 남아 있으면 낮음.
  const cases: { grade: "low" | "mid" | "high"; traits: TraitId[]; grudge: boolean }[] = [
    { grade: "high", traits: ["spear"], grudge: false },
    { grade: "mid", traits: ["fortress"], grudge: false },
    { grade: "low", traits: ["fortress"], grudge: true },
  ];
  for (const c of cases) {
    const chance = content.campaign.birth.compat.chance[c.grade];
    it(`상성 ${c.grade}: 부부의 시간 1회에 ${chance * 100}% ± 1.5%p`, () => {
      const base = newGame(1, content);
      const m = spouse(50);
      m.profile.traits = c.traits;
      if (c.grudge) m.grudge = true;
      base.family = [m];
      expect(compatibility(base, m, content).grade).toBe(c.grade);
      const n = 10_000;
      let births = 0;
      for (let i = 0; i < n; i += 1) {
        const s = structuredClone(base);
        s.children = [];
        s.seed = i;
        expect(takeCoupleTime(s, m.id, content)).toBeUndefined();
        births += s.children.length;
      }
      expect(Math.abs(births / n - chance)).toBeLessThan(0.015);
    });
  }
});

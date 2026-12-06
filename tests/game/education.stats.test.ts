import { describe, expect, it } from "vitest";
import { loadContent } from "@content/load";
import { createRng } from "@engine/rng";
import { rollAptitude } from "@game/education";
import type { Child } from "@game/types";

/**
 * 4단계 T44 완료 기준: 적성 결정 비율(±2%p).
 * 6~11세에 후열만 받은 성채 혈통 아이: 후열 60% + 무작위 10%/3, 전열(성채의 열) 30% + 10%/3, 중열 10%/3.
 */

const content = loadContent();
const a = content.campaign.education.aptitude;

function child(): Child {
  const v = 50;
  return {
    id: "edel-r9-c1",
    motherId: "edel-r9",
    name: "아이",
    sex: "f",
    age: 12,
    bornAt: { year: 0, season: 0, week: 0 },
    traits: ["fortress"],
    seed: {
      stats: { hp: v, def: v, thr: v, atk: v, crit: v, mind: v, spd: v, sup: v },
      lead: v,
      neg: v,
    },
    shownRange: 0,
    education: [6, 7, 8, 9, 10, 11].map((age) => ({ age, policy: "back" as const })),
  };
}

describe("적성 발현 (통계)", () => {
  it("가장 많이 받은 열 60%, 혈통 열 30%, 무작위 10%", () => {
    const n = 20_000;
    const count: Record<string, number> = { F: 0, M: 0, B: 0, flank: 0 };
    const c = child();
    for (let i = 0; i < n; i += 1) count[rollAptitude(c, content, createRng(i))]! += 1;
    const random = (1 - a.taught - a.lineage) / 3;
    expect(Math.abs(count.B! / n - (a.taught + random))).toBeLessThan(0.02);
    expect(Math.abs(count.F! / n - (a.lineage + random))).toBeLessThan(0.02);
    expect(Math.abs(count.M! / n - random)).toBeLessThan(0.02);
    expect(count.flank).toBe(0);
  });
});

import { describe, expect, it } from "vitest";
import { loadContent } from "@content/load";
import { createRng } from "@engine/rng";
import { yearlyBirths } from "@game/birth";
import { newGame } from "@game/newGame";
import type { FamilyMember } from "@game/types";

/** 4단계 T43 완료 기준: 출생 확률 통계. 친밀 구간별 ±1.5%p(기획서 16장 표). */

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
  for (const band of content.campaign.birth.bands) {
    it(`친밀 ${band.min} 구간: 해마다 ${band.chance * 100}% ± 1.5%p`, () => {
      const s = newGame(1, content);
      s.family = [spouse(band.min)];
      const n = 10_000;
      let births = 0;
      for (let i = 0; i < n; i += 1) {
        s.children = [];
        s.family[0]!.age = 22;
        yearlyBirths(s, content, createRng(i).fork(`birth:${i}`));
        births += s.children.length;
      }
      expect(Math.abs(births / n - band.chance)).toBeLessThan(0.015);
    });
  }
});

import { describe, expect, it } from "vitest";
import { loadContent } from "@content/load";
import { createRng } from "@engine/rng";
import { newGame } from "@game/newGame";
import { yearlyRoyals } from "@game/royals";

/** 4단계 T38 완료 기준: 출생 확률 통계. 왕국 100개 × 50년에서 15% ± 1%p(기획서 15.2절). */

const content = loadContent();

describe("왕족 출생 (통계)", () => {
  it("해마다 왕국당 15% ± 1%p로 아이가 태어난다", () => {
    let kingdoms = 0;
    let births = 0;
    for (let seed = 1; kingdoms < 100; seed += 1) {
      const s = newGame(seed, content);
      kingdoms += Object.keys(s.kingdoms).length;
      for (let y = 0; y < 50; y += 1) {
        s.clock = { year: s.clock.year + 1, season: 0, week: 0 };
        const before = Object.fromEntries(Object.values(s.kingdoms).map((k) => [k.id, k.royalSeq]));
        yearlyRoyals(s, content, createRng(seed).fork(`royals:${s.clock.year}`));
        for (const k of Object.values(s.kingdoms)) births += k.royalSeq - before[k.id]!;
      }
    }
    const rate = births / (kingdoms * 50);
    expect(rate).toBeGreaterThan(content.campaign.royals.birthChance - 0.01);
    expect(rate).toBeLessThan(content.campaign.royals.birthChance + 0.01);
  });
});

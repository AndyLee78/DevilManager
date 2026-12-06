import { describe, expect, it } from "vitest";
import { loadContent } from "@content/load";
import { atRank } from "@game/levels";
import { newGame } from "@game/newGame";
import { settleUnrest, unrestFactors } from "@game/vassal";

/** 3단계 T33 완료 기준: 반란 확률 통계. 불만 90에서 30% ± 2%p(기획서 19.1절). */

const content = loadContent();
const V = "bern";

describe("반란 확률 (통계)", () => {
  it("계절 끝 판정 불만 90이면 30% ± 2%p로 반란이 난다", () => {
    const base = atRank(newGame(11, content), "demon", content);
    base.territories[V] = {
      kingdomId: V,
      status: "vassal",
      since: { ...base.clock },
      garrison: [base.player.units[0]!.id],
      unrest: 0,
      tax: content.campaign.conquest.vassalTax,
    };
    const add = unrestFactors(base, V, content).reduce((a, f) => a + f.amount, 0);
    base.territories[V]!.unrest = 90 - add;
    const n = 12_000;
    let rebels = 0;
    for (let i = 0; i < n; i += 1) {
      const s = structuredClone(base);
      s.clock = { year: 1 + Math.floor(i / 4), season: (i % 4) as 0 | 1 | 2 | 3, week: 0 };
      // 판정 직전 불만이 90인지 확인한다(첫 판만).
      if (i === 0) {
        const probe = structuredClone(s);
        settleUnrest(probe, content);
        expect(probe.territories[V]!.unrest).toBe(90);
      }
      if (settleUnrest(s, content).includes(V)) rebels += 1;
    }
    expect(Math.abs(rebels / n - 0.3)).toBeLessThan(0.02);
  });
});

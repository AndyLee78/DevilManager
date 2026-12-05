import { describe, expect, it } from "vitest";
import { loadContent } from "@content/load";
import { buildArmy, displayAbility } from "@engine/battle/build";
import { damage } from "@engine/battle/round";
import { simulateBattle } from "@engine/battle/simulate";
import type {
  ArmyInput,
  CellId,
  StatBlock,
  StatId,
  TroopId,
  UnitInput,
} from "@engine/battle/types";
import { createRng } from "@engine/rng";

/** 2단계 T12 / 데이터 명세 8.1: 부대 8능력 입력. */

const content = loadContent();
const STATS: readonly StatId[] = ["hp", "def", "thr", "atk", "crit", "mind", "spd", "sup"];
const off = content.balance.unit.offStatMult;

function mainsOf(troop: TroopId): ReadonlySet<StatId> {
  return new Set(content.troops.find((t) => t.id === troop)!.mainStats);
}

/** ability 하나를 8능력으로 펼친다: 주 능력 = ability, 나머지 = ability × offStatMult. */
function spread(troop: TroopId, ability: number): StatBlock {
  const mains = mainsOf(troop);
  return Object.fromEntries(
    STATS.map((s) => [s, mains.has(s) ? ability : ability * off]),
  ) as StatBlock;
}

function tacticArmy(tactic: "bulwark" | "wedge" | "wings", withStats: boolean): ArmyInput {
  return {
    units: content.tactics[tactic].map((slot, i) => {
      const troop = slot.troop as TroopId;
      const ability = 40 + ((i * 7) % 30);
      const unit: UnitInput = {
        id: `u${i}`,
        troop,
        cell: slot.cell as CellId,
        ability,
        cohesion: 20 + ((i * 11) % 60),
        // 장군을 몇 칸에 붙여 장군 가중 경로도 함께 본다.
        ...(i % 4 === 0 ? { general: { id: `g${i}`, ability: 75 } } : {}),
      };
      return withStats ? { ...unit, stats: spread(troop, ability) } : unit;
    }),
  };
}

describe("부대 8능력 (데이터 명세 8.1)", () => {
  for (const tactic of ["bulwark", "wedge", "wings"] as const) {
    it(`${tactic}: ability 경로와 같은 값을 stats로 펼친 경로가 같다`, () => {
      const viaAbility = buildArmy(tacticArmy(tactic, false), "a", content);
      const viaStats = buildArmy(tacticArmy(tactic, true), "a", content);
      for (const [i, a] of viaAbility.entries()) {
        const b = viaStats[i]!;
        for (const s of STATS) {
          expect(b.eff[s], `${a.id} eff.${s}`).toBeCloseTo(a.eff[s], 10);
          expect(b.duelEff[s], `${a.id} duelEff.${s}`).toBeCloseTo(a.duelEff[s], 10);
        }
        expect(b.maxHp).toBeCloseTo(a.maxHp, 10);
      }
    });
  }

  it("두 경로로 한 전투 전체의 결과도 같다", () => {
    const run = (withStats: boolean) =>
      simulateBattle(
        { a: tacticArmy("bulwark", withStats), b: tacticArmy("wedge", withStats) },
        content,
        createRng(1234),
      );
    expect(run(true)).toEqual(run(false));
  });

  it("방어만 높은 궁대는 같은 공격에 피해를 덜 받는다", () => {
    const base: UnitInput = { id: "x", troop: "archer", cell: "B3", ability: 50, cohesion: 40 };
    const plain = buildArmy({ units: [base] }, "a", content)[0]!;
    const tough = buildArmy({ units: [{ ...base, stats: { def: 90 } }] }, "a", content)[0]!;
    expect(tough.eff.def).toBeGreaterThan(plain.eff.def);
    // 방어 말고는 그대로다.
    for (const s of STATS.filter((x) => x !== "def")) {
      expect(tough.eff[s], s).toBeCloseTo(plain.eff[s], 10);
    }
    const attack = 60;
    const defMult = 1;
    expect(damage(attack, tough.eff.def, defMult, content.balance)).toBeLessThan(
      damage(attack, plain.eff.def, defMult, content.balance),
    );
  });

  it("주 능력이 아닌 능력만 올려도 그 능력이 그대로 반영된다", () => {
    const base: UnitInput = { id: "x", troop: "shield", cell: "F3", ability: 50, cohesion: 40 };
    expect(mainsOf("shield").has("crit")).toBe(false);
    const plain = buildArmy({ units: [base] }, "a", content)[0]!;
    const sharp = buildArmy({ units: [{ ...base, stats: { crit: 80 } }] }, "a", content)[0]!;
    // 0.6배 구분 없이 80을 그대로 쓰므로 비율은 80 / (50 × offStatMult)다.
    expect(sharp.eff.crit / plain.eff.crit).toBeCloseTo(80 / (50 * off), 10);
  });

  it("표시용 능력은 병종 주 능력 3개의 평균이다", () => {
    const mains = [...mainsOf("priest")];
    const stats: Partial<StatBlock> = { [mains[0]!]: 30, [mains[1]!]: 60, [mains[2]!]: 90 };
    expect(displayAbility({ troop: "priest", ability: 10, stats }, content)).toBeCloseTo(60, 10);
    expect(displayAbility({ troop: "priest", ability: 55 }, content)).toBe(55);
  });
});

import { describe, expect, it } from "vitest";
import { loadContent } from "@content/load";
import { buildArmy } from "@engine/battle/build";
import { simulateBattle } from "@engine/battle/simulate";
import type {
  ArmyInput,
  CellId,
  GeneralInput,
  Row,
  StatBlock,
  StatId,
  TroopId,
  UnitInput,
} from "@engine/battle/types";
import { createRng } from "@engine/rng";

/** 3단계 T25 / 데이터 명세 9.1: 장군 8능력 입력. */

const content = loadContent();
const STATS: readonly StatId[] = ["hp", "def", "thr", "atk", "crit", "mind", "spd", "sup"];
/** 기획서 6.1절: 노화로 떨어지는 신체 능력 6개. */
const PHYSICAL: readonly StatId[] = ["hp", "def", "thr", "atk", "crit", "spd"];
const off = content.balance.unit.offStatMult;
const ROW_TROOP: Record<Row, TroopId> = { F: "shield", M: "priest", B: "archer" };

/** 장군 ability를 자연 열 기본 병종의 주 능력 기준으로 8능력으로 펼친다. */
function spread(row: Row, ability: number): StatBlock {
  const mains = new Set(content.troops.find((t) => t.id === ROW_TROOP[row])!.mainStats);
  return Object.fromEntries(
    STATS.map((s) => [s, mains.has(s) ? ability : ability * off]),
  ) as StatBlock;
}

function tacticArmy(tactic: "bulwark" | "wedge" | "wings", withStats: boolean): ArmyInput {
  return {
    units: content.tactics[tactic].map((slot, i) => {
      const troop = slot.troop as TroopId;
      const cell = slot.cell as CellId;
      const unit: UnitInput = {
        id: `u${i}`,
        troop,
        cell,
        ability: 40 + ((i * 7) % 30),
        cohesion: 20 + ((i * 11) % 60),
      };
      if (i % 3 !== 0) return unit;
      // 자연 열을 열마다 돌려 세 기본 병종의 주 능력 경로를 모두 본다.
      const naturalRow = (["F", "M", "B"] as const)[i % 9 === 0 ? 0 : i % 9 === 3 ? 1 : 2];
      const ability = 55 + i;
      const general: GeneralInput = {
        id: `g${i}`,
        ability,
        naturalRow,
        ...(withStats ? { stats: spread(naturalRow, ability) } : {}),
      };
      return { ...unit, general };
    }),
  };
}

describe("장군 8능력 (데이터 명세 9.1)", () => {
  for (const tactic of ["bulwark", "wedge", "wings"] as const) {
    it(`${tactic}: ability 경로와 stats로 펼친 경로의 eff, duelEff가 같다`, () => {
      const viaAbility = buildArmy(tacticArmy(tactic, false), "a", content);
      const viaStats = buildArmy(tacticArmy(tactic, true), "a", content);
      expect(viaAbility.some((u) => u.generalId !== undefined)).toBe(true);
      for (const [i, a] of viaAbility.entries()) {
        const b = viaStats[i]!;
        for (const s of STATS) {
          expect(b.eff[s]).toBeCloseTo(a.eff[s], 10);
          expect(b.duelEff[s]).toBeCloseTo(a.duelEff[s], 10);
        }
      }
    });
  }

  it("두 경로의 전투 결과가 같다", () => {
    for (const tactic of ["bulwark", "wedge", "wings"] as const) {
      const run = (withStats: boolean) =>
        simulateBattle(
          {
            a: tacticArmy(tactic, withStats),
            b: tacticArmy("bulwark", false),
            recordEvents: false,
          },
          content,
          createRng(7),
        );
      const x = run(false);
      const y = run(true);
      expect(y.winner).toBe(x.winner);
      expect(y.reason).toBe(x.reason);
      expect(y.endRound).toBe(x.endRound);
      expect(y).toEqual(x);
    }
  });

  it("신체 능력만 떨어진 장군의 결투 능력은 전열에서 떨어지고 중열에서는 그대로다", () => {
    const ability = 70;
    const young = spread("F", ability);
    const old: StatBlock = { ...young };
    for (const s of PHYSICAL) old[s] = young[s] - 8;

    const duel = (cell: CellId, troop: TroopId, stats: StatBlock) => {
      const unit: UnitInput = {
        id: "u",
        troop,
        cell,
        ability: 50,
        cohesion: 40,
        general: { id: "g", ability, naturalRow: "F", stats },
      };
      return buildArmy({ units: [unit] }, "a", content)[0]!.duelEff;
    };

    // 전열 결투는 위협과 방어로 겨룬다.
    const frontYoung = duel("F4", "shield", young);
    const frontOld = duel("F4", "shield", old);
    expect(frontOld.thr).toBeLessThan(frontYoung.thr);
    expect(frontOld.def).toBeLessThan(frontYoung.def);

    // 중열 결투는 정신과 지원으로 겨룬다. 신체 능력이 떨어져도 그대로다.
    const midYoung = duel("M4", "priest", young);
    const midOld = duel("M4", "priest", old);
    expect(midOld.mind).toBe(midYoung.mind);
    expect(midOld.sup).toBe(midYoung.sup);
  });

  it("stats에 빠진 능력은 ability 규칙으로 채운다", () => {
    const unit = (stats?: Partial<StatBlock>): UnitInput => ({
      id: "u",
      troop: "shield",
      cell: "F4",
      ability: 50,
      cohesion: 40,
      general: { id: "g", ability: 60, naturalRow: "F", ...(stats ? { stats } : {}) },
    });
    const full = buildArmy({ units: [unit()] }, "a", content)[0]!;
    const partial = buildArmy({ units: [unit({ thr: 30 })] }, "a", content)[0]!;
    expect(partial.duelEff.thr).toBeLessThan(full.duelEff.thr);
    expect(partial.duelEff.def).toBe(full.duelEff.def);
  });
});

import { describe, expect, it } from "vitest";
import { loadContent } from "@content/load";
import { buildArmy } from "@engine/battle/build";
import type { ArmyInput, BattleUnit, Row, StatId } from "@engine/battle/types";

const STATS: readonly StatId[] = ["hp", "def", "thr", "atk", "crit", "mind", "spd", "sup"];

function shieldWithGeneral(cell: `${Row}${1 | 2 | 3 | 4 | 5 | 6 | 7}`, naturalRow: Row): ArmyInput {
  return {
    units: [
      {
        id: cell,
        troop: "shield",
        cell,
        ability: 70,
        cohesion: 50,
        general: { id: "general", ability: 90, naturalRow },
      },
    ],
  };
}

function expectBuilt(unit: BattleUnit, eff: number[], duelEff: number[], maxHp: number): void {
  for (const [index, stat] of STATS.entries()) {
    const effValue = eff[index];
    const duelValue = duelEff[index];
    expect(effValue, stat).toBeDefined();
    expect(duelValue, stat).toBeDefined();
    if (effValue === undefined || duelValue === undefined) {
      continue;
    }
    expect(unit.eff[stat], `eff.${stat}`).toBeCloseTo(effValue, 4);
    expect(unit.duelEff[stat], `duelEff.${stat}`).toBeCloseTo(duelValue, 4);
  }
  expect(unit.maxHp).toBeCloseTo(maxHp, 4);
  expect(unit.morale).toBeCloseTo(85, 4);
  expect(unit.leadBonus).toBeCloseTo(0.027, 4);
}

describe("장군 적성 상승", () => {
  const content = loadContent();

  it("후열 방패대에 후열 성향 장군이 붙으면 어색(1)이다", () => {
    const unit = buildArmy(shieldWithGeneral("B4", "B"), "a", content)[0];
    expect(unit).toBeDefined();
    if (unit === undefined) {
      return;
    }
    const baseHp =
      70 * content.balance.general.unitWeight +
      90 * content.balance.unit.offStatMult * content.balance.general.generalWeight;
    const coh =
      content.balance.cohesion.base +
      50 / content.balance.cohesion.divisor +
      90 * content.balance.general.leadK;
    expect(unit.eff.hp / (baseHp * coh)).toBeCloseTo(content.balance.aptitude.awkward, 4);
    expectBuilt(
      unit,
      [50.96032, 50.96032, 50.96032, 44.08224, 44.08224, 35.64096, 44.08224, 35.64096],
      [58.0338, 58.0338, 58.0338, 96.723, 96.723, 58.0338, 96.723, 58.0338],
      305.76192,
    );
  });

  it("중열 방패대에 중열 성향 장군이 붙으면 능숙(2)이다", () => {
    const unit = buildArmy(shieldWithGeneral("M4", "M"), "a", content)[0];
    expect(unit).toBeDefined();
    if (unit === undefined) {
      return;
    }
    const baseHp =
      70 * content.balance.general.unitWeight +
      90 * content.balance.unit.offStatMult * content.balance.general.generalWeight;
    const coh =
      content.balance.cohesion.base +
      50 / content.balance.cohesion.divisor +
      90 * content.balance.general.leadK;
    expect(unit.eff.hp / (baseHp * coh)).toBeCloseTo(content.balance.aptitude.proficient, 4);
    expectBuilt(
      unit,
      [63.7004, 63.7004, 63.7004, 44.5512, 44.5512, 55.1028, 55.1028, 55.1028],
      [58.0338, 58.0338, 58.0338, 58.0338, 58.0338, 96.723, 96.723, 96.723],
      382.2024,
    );
  });
});

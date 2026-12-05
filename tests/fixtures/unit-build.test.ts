import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { loadContent } from "@content/load";
import { buildArmy } from "@engine/battle/build";
import type { StatId } from "@engine/battle/types";
import { fixtureArmy, type FixtureArmyInput } from "./fixture-army";

const STATS: readonly StatId[] = ["hp", "def", "thr", "atk", "crit", "mind", "spd", "sup"];

interface UnitBuildCase {
  description: string;
  input: FixtureArmyInput;
  expected: {
    eff: Record<StatId, number>;
    duelEff: Record<StatId, number>;
    maxHp: number;
    morale: number;
    leadBonus: number;
  };
}

const fixtures = JSON.parse(
  readFileSync(path.join(process.cwd(), "sim/fixtures/battle_fixtures.json"), "utf8"),
) as { unitBuild: UnitBuildCase[] };

describe("부대 생성 fixture", () => {
  const content = loadContent();

  it.each(fixtures.unitBuild)("$description", (item) => {
    const army = fixtureArmy(item.input, content.balance.general.attachCohesion);
    const built = buildArmy(army, "a", content).find((unit) => unit.cell === item.input.pickCell);
    expect(built, item.input.pickCell).toBeDefined();
    if (built === undefined) {
      return;
    }
    for (const stat of STATS) {
      expect(built.eff[stat], `eff.${stat}`).toBeCloseTo(item.expected.eff[stat], 4);
      expect(built.duelEff[stat], `duelEff.${stat}`).toBeCloseTo(item.expected.duelEff[stat], 4);
    }
    expect(built.maxHp).toBeCloseTo(item.expected.maxHp, 4);
    expect(built.morale).toBeCloseTo(item.expected.morale, 4);
    expect(built.leadBonus).toBeCloseTo(item.expected.leadBonus, 4);
  });
});

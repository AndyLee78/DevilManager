import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { loadContent } from "@content/load";
import { coverRatio, damage } from "@engine/battle/round";

interface DamageCase {
  A: number;
  D: number;
  defMult: number;
  expected: number;
}

interface CoverCase {
  neighborCohesions: number[];
  expected: number;
}

const fixtures = JSON.parse(
  readFileSync(path.join(process.cwd(), "sim/fixtures/battle_fixtures.json"), "utf8"),
) as { damage: DamageCase[]; cover: CoverCase[] };

describe("피해·연대 커버", () => {
  const balance = loadContent().balance;

  it.each(fixtures.damage)("damage A $A D $D defMult $defMult", (item) => {
    expect(damage(item.A, item.D, item.defMult, balance)).toBeCloseTo(item.expected, 4);
  });

  it.each(fixtures.cover)("cover $neighborCohesions", (item) => {
    expect(coverRatio(item.neighborCohesions, balance)).toBeCloseTo(item.expected, 4);
  });
});

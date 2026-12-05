import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { loadContent } from "@content/load";
import { duelDamage } from "@engine/battle/duel";

interface DuelDamageCase {
  A: number;
  D: number;
  expected: number;
}

const fixtures = JSON.parse(
  readFileSync(path.join(process.cwd(), "sim/fixtures/battle_fixtures.json"), "utf8"),
) as { duelDamage: DuelDamageCase[] };

describe("결투 피해", () => {
  const balance = loadContent().balance;

  it.each(fixtures.duelDamage)("A $A D $D", (item) => {
    expect(duelDamage(item.A, item.D, balance)).toBeCloseTo(item.expected, 4);
  });
});

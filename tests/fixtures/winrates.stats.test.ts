import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { loadContent } from "@content/load";
import { measureBothSides, type WinrateCase } from "../../tools/winrate.ts";

const fixtures = JSON.parse(
  readFileSync(path.join(process.cwd(), "sim/fixtures/battle_fixtures.json"), "utf8"),
) as { winRates: WinrateCase[] };

describe("승률 fixture", () => {
  const content = loadContent();

  it.each(fixtures.winRates)("$id", { timeout: 600_000 }, (item) => {
    const actual = measureBothSides(
      content,
      item.a,
      item.b,
      item.battlesPerSide,
      item.condSd,
      1,
      2,
    );
    expect(actual).toBeGreaterThanOrEqual(item.expected - item.tolerance);
    expect(actual).toBeLessThanOrEqual(item.expected + item.tolerance);
  });
});

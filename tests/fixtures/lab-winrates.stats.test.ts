import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { loadContent } from "@content/load";
import { labContent, runLab } from "@ui/lab/labSim";
import type { WinrateCase } from "../../tools/winrate.ts";

const fixtures = JSON.parse(
  readFileSync(path.join(process.cwd(), "sim/fixtures/battle_fixtures.json"), "utf8"),
) as { winRates: WinrateCase[] };

/** 작업 지시서 T11 완료 기준: 실험실에 같은 조건을 넣으면 fixture와 ±5%p. */
const LAB_TOLERANCE = 0.05;

describe("실험실 승률이 fixture와 맞는다", () => {
  const content = loadContent();

  it.each(fixtures.winRates)("$id", { timeout: 600_000 }, (item) => {
    const config = {
      a: item.a,
      b: item.b,
      condSd: item.condSd,
      battles: item.battlesPerSide,
      swapSides: true,
      seed: 1,
    };
    const stats = runLab(labContent(content, config, {}), config);
    expect(Math.abs(stats.aWinRate - item.expected)).toBeLessThanOrEqual(LAB_TOLERANCE);
  });
});

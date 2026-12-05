import { describe, expect, it } from "vitest";
import { loadContent } from "@content/load";
import { aptStep } from "@engine/battle/build";

describe("경기병 적성", () => {
  const hybridLanes = loadContent().balance.grid.hybridLanes;

  it("중열은 부자연, F4는 어색, F1은 자연이다", () => {
    expect(aptStep("flank", "M", 4, hybridLanes)).toBe(0);
    expect(aptStep("flank", "F", 4, hybridLanes)).toBe(1);
    expect(aptStep("flank", "F", 1, hybridLanes)).toBe(3);
  });
});

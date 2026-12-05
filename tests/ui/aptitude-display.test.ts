import { describe, expect, it } from "vitest";
import { loadContent } from "@content/load";
import { aptStep } from "@engine/battle/build";
import { aptitudeKeyForTroopCell } from "@ui/formation/aptitudeDisplay";

describe("aptitude display", () => {
  const content = loadContent();

  it("엔진 aptStep 결과를 문자열 키로만 매핑한다", () => {
    const hybrid = content.balance.grid.hybridLanes;
    expect(aptitudeKeyForTroopCell(content, "shield", "F3")).toBe("natural");
    expect(aptStep("F", "F", 3, hybrid)).toBe(3);

    expect(aptitudeKeyForTroopCell(content, "shield", "B3")).toBe("unnatural");
    expect(aptStep("F", "B", 3, hybrid)).toBe(0);

    expect(aptitudeKeyForTroopCell(content, "cavalry", "F1")).toBe("natural");
    expect(aptStep("flank", "F", 1, hybrid)).toBe(3);

    expect(aptitudeKeyForTroopCell(content, "cavalry", "M4")).toBe("unnatural");
  });
});

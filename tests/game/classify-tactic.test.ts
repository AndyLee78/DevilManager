import { describe, expect, it } from "vitest";
import { loadContent } from "@content/load";
import type { CellId } from "@engine/battle/types";
import { classifyTactic } from "@game/expedition";
import { TACTIC_IDS } from "@game/formation";
import type { FormationState } from "@game/types";

/** Q-037 답 C: 왕국이 읽는 플레이어 습관은 다섯 전술 중 칸이 가장 많이 겹치는 것. */

const content = loadContent();

function formation(cells: readonly string[]): FormationState {
  return {
    cells: Object.fromEntries(cells.map((c, i) => [c as CellId, `u${i}`])),
    reserves: [],
  };
}

describe("습관 분류(classifyTactic)", () => {
  it("각 전술의 칸 그대로면 그 전술로 읽는다", () => {
    for (const t of TACTIC_IDS) {
      expect(classifyTactic(formation(content.tactics[t].map((s) => s.cell)), content)).toBe(t);
    }
  });

  it("경기병이 없어 레인 1~4에 셋 줄로 몰아 서도 사선(좌)로 읽는다", () => {
    // 진단에서 본 실제 군대의 사선: F1~F4 방패, M2~M4 사제, B1~B4 궁수
    const cells = ["F1", "F2", "F3", "F4", "M2", "M3", "M4", "B1", "B2", "B3", "B4"];
    expect(classifyTactic(formation(cells), content)).toBe("obliqueLeft");
  });

  it("레인 4~7에 몰리면 사선(우)로 읽는다", () => {
    const cells = ["F4", "F5", "F6", "F7", "M4", "M5", "M7", "B4", "B5", "B6", "B7"];
    expect(classifyTactic(formation(cells), content)).toBe("obliqueRight");
  });
});

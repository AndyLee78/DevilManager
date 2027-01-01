import { describe, expect, it } from "vitest";
import { loadContent } from "@content/load";
import { simulateBattle } from "@engine/battle/simulate";
import type { ArmyInput, CellId, TroopId } from "@engine/battle/types";
import { createRng } from "@engine/rng";
import { deployView, type DeployView } from "@game/deployView";
import { assignFormation } from "@game/formation";
import { newGame } from "@game/newGame";
import { planHint } from "@game/planHint";
import { tacticAdvice } from "@game/tacticAdvice";
import type { TacticId, UnitState } from "@game/types";

/** T174: 권하는 작전은 우리에게 있는 병종으로 제자리에 설 수 있는 것이다. */

const content = loadContent();
const TROOPS: readonly TroopId[] = ["shield", "priest", "archer", "cavalry"];

/** 방패대, 사제대, 궁대, 경기병의 수로 만든 출전 부대와, 자주 쓰는 전술만 아는 적. */
function view(counts: readonly number[], enemy: TacticId, cohesion = 60): DeployView {
  const base = deployView(newGame(1, content), content)!;
  return {
    ...base,
    targetKind: "kingdom",
    pool: counts.flatMap((n, i) =>
      Array.from({ length: n }, (_, j) => ({
        id: `${TROOPS[i]!}${j}`,
        name: "",
        troop: TROOPS[i]!,
        ability: 60,
        cohesion,
      })),
    ),
    formation: { cells: {}, reserves: [] },
    enemy: { kind: "fog", level: 2, usualTactic: enemy, cohesion },
  };
}

/** 그 전술로 세워, 예시 배치 그대로인 같은 힘의 적과 싸운 승률. */
function rate(v: DeployView, ours: TacticId, enemy: TacticId, cohesion = 60, n = 60): number {
  const units = v.pool.map((u) => ({ ...u, aptitudeBonus: {} }) as unknown as UnitState);
  const by = new Map(units.map((u) => [u.id, u]));
  const cells = assignFormation(units, ours, content).cells;
  const a: ArmyInput = {
    units: (Object.entries(cells) as [CellId, string][]).map(([cell, id]) => ({
      id,
      troop: by.get(id)!.troop,
      cell,
      ability: 60,
      cohesion,
    })),
  };
  const b: ArmyInput = {
    units: content.tactics[enemy].map((s) => ({
      id: `b${s.cell}`,
      troop: s.troop as TroopId,
      cell: s.cell as CellId,
      ability: 60,
      cohesion,
    })),
  };
  let wins = 0;
  for (let i = 0; i < n; i += 1) {
    if (simulateBattle({ a, b, recordEvents: false }, content, createRng(i)).winner === "a") {
      wins += 1;
    }
  }
  return wins / n;
}

describe("우리 병종을 보고 권한다", () => {
  it("병종이 맞으면 상성대로 권한다", () => {
    expect(tacticAdvice(view([4, 5, 2, 0], "wedge"), content).good).toBe("bulwark");
    expect(tacticAdvice(view([3, 3, 5, 0], "wings"), content).good).toBe("wedge");
  });

  it("상성이 맞아도 설 병종이 모자라면, 유리한 것 가운데 더 제자리에 서는 전술을 권한다", () => {
    // 사제대가 셋뿐이라 방벽의 중열 다섯을 채우지 못한다.
    const v = view([3, 3, 3, 2], "wedge");
    const hint = planHint(v, assignFormationCells(v, "wings"), content);
    expect(hint).toMatchObject({ kind: "better", passed: { tactic: "bulwark" } });
    if (hint.kind !== "better") return;
    expect(hint.tactics).not.toContain("bulwark");
    expect(hint.passed!.out).toBeGreaterThan(0);
    expect(rate(v, hint.tactics[0]!, "wedge")).toBeGreaterThan(rate(v, "bulwark", "wedge") + 0.3);
  });

  it("상성이 맞는 모양으로 서 있어도 부대가 제자리가 아니면 유리하다고 하지 않는다", () => {
    const v = view([3, 3, 3, 2], "wedge");
    expect(planHint(v, assignFormationCells(v, "bulwark"), content).kind).toBe("better");
  });

  it("나설 부대가 칸보다 적어도 병종을 본다", () => {
    const v = view([4, 2, 3, 0], "bulwark");
    expect(v.pool.length).toBeLessThan(v.fieldSize);
    expect(tacticAdvice(v, content).picks).not.toContain("wings");
  });

  it("반대쪽에 몰린 사선을 이기는 전술은 하나뿐이라 그대로 권한다", () => {
    expect(tacticAdvice(view([5, 5, 1, 0], "obliqueLeft"), content).good).toBe("obliqueRight");
  });
});

function assignFormationCells(v: DeployView, tactic: TacticId) {
  const units = v.pool.map((u) => ({ ...u, aptitudeBonus: {} }) as unknown as UnitState);
  return assignFormation(units, tactic, content).cells;
}

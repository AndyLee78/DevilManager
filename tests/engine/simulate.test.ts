import { describe, expect, it } from "vitest";
import { loadContent } from "@content/load";
import type { Content } from "@content/schema";
import {
  finishBattle,
  isFinished,
  simulateBattle,
  startBattle,
  stepRound,
} from "@engine/battle/simulate";
import type { ArmyInput, BattleInput, CellId, TroopId, UnitInput } from "@engine/battle/types";
import { createRng } from "@engine/rng";

function armyFromTactic(
  content: Content,
  tactic: keyof Content["tactics"],
  ability: number,
  cohesion: number,
): ArmyInput {
  const units: UnitInput[] = content.tactics[tactic].map((slot) => ({
    id: slot.cell,
    troop: slot.troop,
    cell: slot.cell as CellId,
    ability,
    cohesion,
  }));
  return { units };
}

function battleInput(
  content: Content,
  recordEvents = true,
  ability = 70,
  cohesion = 50,
): BattleInput {
  return {
    a: armyFromTactic(content, "bulwark", ability, cohesion),
    b: armyFromTactic(content, "wedge", ability, cohesion),
    recordEvents,
  };
}

function tinyEqualArmies(): BattleInput {
  const make = (side: "a" | "b"): ArmyInput => ({
    units: (
      [
        ["F4", "shield"],
        ["M4", "priest"],
        ["B4", "archer"],
        ["F5", "shield"],
      ] as const
    ).map(([cell, troop]) => ({
      id: `${side}-${cell}`,
      troop: troop as TroopId,
      cell: cell as CellId,
      ability: 20,
      cohesion: 50,
    })),
  });
  return { a: make("a"), b: make("b"), recordEvents: true };
}

describe("전투 API", () => {
  const content = loadContent();

  it("같은 시드로 두 번 돌린 전투의 결과와 이벤트 로그가 같다", () => {
    const input = battleInput(content);
    const first = simulateBattle(input, content, createRng(42));
    const second = simulateBattle(input, content, createRng(42));
    expect(second).toEqual(first);
  });

  it("같은 시드에서 simulateBattle과 startBattle+stepRound 결과가 같다", () => {
    const input = battleInput(content);
    const simulated = simulateBattle(input, content, createRng(7));

    const session = startBattle(input, content, createRng(7));
    while (!isFinished(session)) {
      stepRound(session, {});
    }
    const stepped = finishBattle(session);

    expect(stepped).toEqual(simulated);
  });

  it("양쪽이 같은 수로 함께 4 이하가 되면 후속 판정으로 가고, 모두 같으면 a가 defenderTie로 이긴다", () => {
    const input = tinyEqualArmies();
    // 피해·치명을 끄고 아무도 죽지 않게 해 1라운드 뒤 동수 임계로 멈춘다.
    const quiet = {
      ...content,
      balance: {
        ...content.balance,
        damage: { ...content.balance.damage, hitSpread: 0, k: 0 },
        duel: { ...content.balance.duel, k: 0, spread: 0 },
        middle: { ...content.balance.middle, attackMult: 0, healK: 0 },
        morale: { ...content.balance.morale, k: 0, sameLaneOut: 0, generalFallAdjacent: 0 },
      },
    };
    const result = simulateBattle(input, quiet, createRng(1));
    expect(result.survivors).toEqual({ a: 4, b: 4 });
    expect(result.endRound).toBe(1);
    expect(result.reason).toBe("defenderTie");
    expect(result.winner).toBe("a");
  });

  it("recordEvents=false로 1,000전이 1초 안에 끝나면 통과하고, 넘으면 경고만 한다", () => {
    const input = battleInput(content, false, 70, 50);
    const started = performance.now();
    for (let index = 0; index < 1000; index += 1) {
      simulateBattle(input, content, createRng(index + 1));
    }
    const elapsed = performance.now() - started;
    if (elapsed > 1000) {
      console.warn(`battle benchmark slow: ${elapsed.toFixed(0)}ms for 1000 fights`);
    }
    expect(elapsed).toBeGreaterThan(0);
  });
});

import { describe, expect, it } from "vitest";
import { loadContent } from "@content/load";
import { simulateBattle } from "@engine/battle/simulate";
import type { ArmyInput, BattleInput, CellId, Side, TroopId } from "@engine/battle/types";
import { createRng } from "@engine/rng";
import { lossReason, lossTrials } from "@game/lossReason";
import type { TacticId } from "@game/types";

/** T175: 결과 화면이 말하는 진 까닭은 조건을 하나만 바꿔 다시 싸워 본 결과다. */

const content = loadContent();

function army(tactic: TacticId, ability: number, cohesion: number, id = "u"): ArmyInput {
  return {
    units: content.tactics[tactic].map((s) => ({
      id: `${id}${s.cell}`,
      troop: s.troop as TroopId,
      cell: s.cell as CellId,
      ability,
      cohesion,
    })),
  };
}

const fight = (ours: ArmyInput, theirs: ArmyInput, side: Side = "a"): BattleInput =>
  side === "a" ? { a: ours, b: theirs } : { a: theirs, b: ours };

describe("진 까닭", () => {
  it("같은 배치로 다시 싸워도 해볼 만했으면 아깝게 진 것이다", () => {
    const input = fight(army("wedge", 60, 60), army("wedge", 55, 60, "e"));
    expect(lossReason(input, "a", content)).toEqual({ kind: "close" });
  });

  it.each(["a", "b"] as const)(
    "같은 부대로 다른 전술이었으면 이겼을 때는 배치다 (%s 진영)",
    (side) => {
      const ours = army("wedge", 60, 60);
      const input = fight(ours, army("bulwark", 60, 60, "e"), side);
      const reason = lossReason(input, side, content);
      expect(reason.kind).toBe("formation");
      if (reason.kind !== "formation") return;
      // 까닭을 구할 때와 다른 수로 싸워도 그 전술이 더 낫다.
      const trials = lossTrials(input, side, content, 80);
      expect(trials.tactic(reason.tactic)).toBeGreaterThan(trials.same() + 0.3);
    },
  );

  it("어느 배치로도 어려우면 모자란 것을 짚는다: 연대, 능력, 부대 수", () => {
    const foe = army("bulwark", 60, 80, "e");
    expect(lossReason(fight(army("bulwark", 60, 15), foe), "a", content)).toEqual({
      kind: "power",
      lack: "cohesion",
    });
    expect(lossReason(fight(army("bulwark", 35, 80), foe), "a", content)).toEqual({
      kind: "power",
      lack: "ability",
    });
    const few = army("bulwark", 60, 80);
    few.units = few.units.slice(0, 6);
    expect(lossReason(fight(few, foe), "a", content)).toEqual({ kind: "power", lack: "numbers" });
  });

  it("하나를 채워서 될 차이가 아니면 무엇이 모자랐다고 하지 않는다", () => {
    const input = fight(army("bulwark", 30, 10), army("bulwark", 90, 90, "e"));
    expect(lossReason(input, "a", content)).toEqual({ kind: "power" });
  });

  it("같은 전투면 늘 같은 답이고, 입력을 바꾸지 않는다", () => {
    const input = fight(army("wedge", 50, 30), army("bulwark", 60, 60, "e"));
    const before = structuredClone(input);
    const first = lossReason(input, "a", content);
    expect(lossReason(input, "a", content)).toEqual(first);
    expect(input).toEqual(before);
  });

  it("장군과 예비대, 공성에서도 답이 나온다", () => {
    const ours = army("wedge", 50, 40);
    ours.units[0]!.general = { id: "g", ability: 70 };
    ours.reserves = [{ ...ours.units[1]!, id: "r" }];
    const input: BattleInput = {
      a: army("bulwark", 60, 60, "e"),
      b: ours,
      siege: { gateHp: 600, wall: 30, defenderThrMult: 1.1, gateDamageRatio: 0.25 },
    };
    expect(simulateBattle(input, content, createRng(1)).winner).toBe("a");
    expect(["formation", "power"]).toContain(lossReason(input, "b", content).kind);
  });
});

import { describe, expect, it } from "vitest";
import { loadContent } from "@content/load";
import { bossWinner, routWinner } from "@engine/battle/outcome";
import { decideAfterRound, simulateBattle, startBattle, stepRound } from "@engine/battle/simulate";
import type { ArmyInput, BattleInput, CellId, TroopId } from "@engine/battle/types";
import { createRng } from "@engine/rng";

/** 2단계 T13 / 데이터 명세 8.2: 던전 우두머리. */

const content = loadContent();
const threshold = content.balance.outcome.routAtOrBelow;

function army(
  side: "a" | "b",
  ability: number,
  cohesion: number,
  weak?: { cell: CellId; ability: number },
): ArmyInput {
  return {
    units: content.tactics.bulwark.map((slot) => {
      const cell = slot.cell as CellId;
      const isWeak = weak !== undefined && weak.cell === cell;
      return {
        id: `${side}-${cell}`,
        troop: slot.troop as TroopId,
        cell,
        ability: isWeak ? weak.ability : ability,
        cohesion: isWeak ? 0 : cohesion,
      };
    }),
  };
}

/** b의 전열 한 칸에 아주 약한 우두머리를 두고, 나머지 b는 튼튼하게 둔다. */
function bossInput(): { input: BattleInput; bossId: string } {
  const front = content.tactics.bulwark.find((slot) => slot.cell.startsWith("F"))!;
  const cell = front.cell as CellId;
  const bossId = `b-${cell}`;
  return {
    bossId,
    input: {
      a: army("a", 90, 80),
      b: { ...army("b", 85, 80, { cell, ability: 1 }), bossUnitId: bossId },
    },
  };
}

describe("던전 우두머리 (데이터 명세 8.2)", () => {
  it("우두머리가 쓰러지면 남은 부대 수와 상관없이 그 라운드 끝에 진다", () => {
    const { input, bossId } = bossInput();
    const session = startBattle(input, content, createRng(7));
    let bossFellAt: number | undefined;
    while (!session.finished) {
      stepRound(session, {});
      const boss = session.units.find((u) => u.id === bossId)!;
      if (!boss.alive && bossFellAt === undefined) bossFellAt = session.round;
    }
    expect(bossFellAt).toBeDefined();
    const result = session.result!;
    expect(result.endRound).toBe(bossFellAt);
    expect(result.reason).toBe("bossDown");
    expect(result.winner).toBe("a");
    // 패주에는 한참 못 미쳤는데도 끝났다.
    expect(result.survivors.b).toBeGreaterThan(threshold);
  });

  it("같은 라운드에 패주도 해당하면 우두머리 판정이 먼저다", () => {
    const { input, bossId } = bossInput();
    const session = startBattle(input, content, createRng(7));
    // b를 패주 임계 아래로 줄이고 우두머리도 쓰러뜨린다.
    const bUnits = session.units.filter((u) => u.side === "b");
    for (const [i, u] of bUnits.entries()) {
      if (u.id === bossId || i >= threshold) u.alive = false;
    }
    expect(routWinner(session.units, session.balance)?.reason).toBe("rout");
    const decision = decideAfterRound(session);
    expect(decision?.reason).toBe("bossDown");
    expect(decision?.winner).toBe("a");
  });

  it("어느 진영이든 우두머리를 잃은 쪽이 진다", () => {
    const { input } = bossInput();
    const session = startBattle(input, content, createRng(7));
    const aBoss = session.units.find((u) => u.side === "a")!;
    aBoss.alive = false;
    expect(bossWinner(session.units, { a: aBoss.id })).toMatchObject({
      winner: "b",
      reason: "bossDown",
    });
    expect(bossWinner(session.units, { a: aBoss.id, b: "b-missing" })?.reason).not.toBe("bossDown");
  });

  it("우두머리가 살아 있으면 우두머리 판정은 끼어들지 않는다", () => {
    const { input, bossId } = bossInput();
    const session = startBattle(input, content, createRng(7));
    expect(bossWinner(session.units, { b: bossId })).toBeUndefined();
    expect(bossWinner(session.units, {})).toBeUndefined();
  });

  it("우두머리 없는 전투는 결과가 바뀌지 않는다", () => {
    const plain: BattleInput = { a: army("a", 60, 40), b: army("b", 60, 40) };
    const withUndefined: BattleInput = {
      a: { ...plain.a, bossUnitId: undefined },
      b: { ...plain.b, bossUnitId: undefined },
    };
    for (const seed of [1, 2, 3, 4, 5]) {
      const r1 = simulateBattle(plain, content, createRng(seed));
      const r2 = simulateBattle(withUndefined, content, createRng(seed));
      expect(r2).toEqual(r1);
      expect(r1.reason).not.toBe("bossDown");
    }
  });
});

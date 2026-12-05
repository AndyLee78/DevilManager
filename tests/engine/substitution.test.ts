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
import type {
  ArmyInput,
  BattleEvent,
  BattleInput,
  BattleUnit,
  CellId,
  TroopId,
  UnitInput,
} from "@engine/battle/types";
import { createRng } from "@engine/rng";

function reserve(id: string, troop: TroopId, ability = 70, cohesion = 50): UnitInput {
  return {
    id,
    troop,
    cell: "F1",
    ability,
    cohesion,
  };
}

function fieldUnit(
  id: string,
  troop: TroopId,
  cell: CellId,
  ability = 70,
  cohesion = 50,
  general?: UnitInput["general"],
): UnitInput {
  return {
    id,
    troop,
    cell,
    ability,
    cohesion,
    ...(general === undefined ? {} : { general }),
  };
}

function army(units: UnitInput[], reserves: UnitInput[] = []): ArmyInput {
  return { units, reserves };
}

function quietContent(content: Content): Content {
  return {
    ...content,
    balance: {
      ...content.balance,
      damage: { ...content.balance.damage, hitSpread: 0, k: 0 },
      duel: { ...content.balance.duel, k: 0, spread: 0 },
      middle: { ...content.balance.middle, attackMult: 0, healK: 0 },
      morale: { ...content.balance.morale, k: 0, sameLaneOut: 0, generalFallAdjacent: 0 },
      general: { ...content.balance.general, deathChance: 1 },
    },
  };
}

function hits(events: BattleEvent[], phase?: string): Extract<BattleEvent, { t: "hit" }>[] {
  return events.filter(
    (event): event is Extract<BattleEvent, { t: "hit" }> =>
      event.t === "hit" && (phase === undefined || event.phase === phase),
  );
}

function findUnit(units: BattleUnit[], id: string): BattleUnit {
  const unit = units.find((item) => item.id === id);
  if (unit === undefined) {
    throw new Error(`missing unit ${id}`);
  }
  return unit;
}

function armyFromTactic(
  content: Content,
  tactic: keyof Content["tactics"],
  ability: number,
  cohesion: number,
): ArmyInput {
  return {
    units: content.tactics[tactic].map((slot) => ({
      id: slot.cell,
      troop: slot.troop,
      cell: slot.cell as CellId,
      ability,
      cohesion,
    })),
  };
}

describe("교체", () => {
  const content = loadContent();

  it("진영당 3회를 넘는 교체는 거부되고 거부 이유가 돌아온다", () => {
    const quiet = quietContent(content);
    const input: BattleInput = {
      a: army(
        [
          fieldUnit("a-f4", "shield", "F4"),
          fieldUnit("a-m4", "priest", "M4"),
          fieldUnit("a-b4", "archer", "B4"),
          fieldUnit("a-f5", "shield", "F5"),
        ],
        [
          reserve("r1", "shield"),
          reserve("r2", "shield"),
          reserve("r3", "shield"),
          reserve("r4", "shield"),
        ],
      ),
      b: army([
        fieldUnit("b-f4", "shield", "F4"),
        fieldUnit("b-m4", "priest", "M4"),
        fieldUnit("b-b4", "archer", "B4"),
        fieldUnit("b-f5", "shield", "F5"),
      ]),
    };
    const session = startBattle(input, quiet, createRng(1));
    stepRound(session, {
      substitutions: [
        { side: "a", outUnitId: "a-f4", inReserveId: "r1" },
        { side: "a", outUnitId: "a-m4", inReserveId: "r2" },
        { side: "a", outUnitId: "a-b4", inReserveId: "r3" },
        { side: "a", outUnitId: "a-f5", inReserveId: "r4" },
      ],
    });
    expect(session.subsUsed.a).toBe(3);
    expect(session.lastSubstitutionFailures).toEqual([
      {
        substitution: { side: "a", outUnitId: "a-f5", inReserveId: "r4" },
        reason: "maxSubsExceeded",
      },
    ]);
    expect(findUnit(session.units, "a-f5").alive).toBe(true);
  });

  it("빈 칸 메우기도 1회로 센다", () => {
    const quiet = quietContent(content);
    const input: BattleInput = {
      a: army(
        [fieldUnit("a-f4", "shield", "F4"), fieldUnit("a-m4", "priest", "M4")],
        [reserve("r1", "archer")],
      ),
      b: army([fieldUnit("b-f5", "shield", "F5"), fieldUnit("b-m5", "priest", "M5")]),
    };
    const session = startBattle(input, quiet, createRng(1));
    stepRound(session, {
      substitutions: [{ side: "a", emptyCell: "B4", inReserveId: "r1" }],
    });
    expect(session.subsUsed.a).toBe(1);
    expect(session.lastSubstitutionFailures).toEqual([]);
    const incoming = findUnit(session.units, "r1");
    expect(incoming.alive).toBe(true);
    expect(incoming.cell).toBe("B4");
    expect(incoming.enteredRound).toBe(1);
  });

  it("장군 부대를 빼도 인접 레인 사기 −20, 같은 레인 −15가 없다", () => {
    const quiet = quietContent(content);
    const input: BattleInput = {
      a: army(
        [
          fieldUnit("a-f4", "shield", "F4", 70, 50, {
            id: "gen-a",
            ability: 90,
          }),
          fieldUnit("a-m4", "priest", "M4"),
          fieldUnit("a-f3", "shield", "F3"),
        ],
        [reserve("r1", "shield")],
      ),
      b: army([fieldUnit("b-f5", "shield", "F5")]),
    };
    const session = startBattle(input, quiet, createRng(1));
    const beforeMid = findUnit(session.units, "a-m4").morale;
    const beforeAdj = findUnit(session.units, "a-f3").morale;
    stepRound(session, {
      substitutions: [{ side: "a", outUnitId: "a-f4", inReserveId: "r1" }],
    });
    expect(findUnit(session.units, "a-f4").alive).toBe(false);
    expect(findUnit(session.units, "a-m4").morale).toBe(beforeMid);
    expect(findUnit(session.units, "a-f3").morale).toBe(beforeAdj);
  });

  it("들어온 라운드에는 주도권 사격을 하지 않고, 다음 라운드부터는 한다", () => {
    const tuned: Content = {
      ...content,
      balance: {
        ...content.balance,
        damage: { ...content.balance.damage, hitSpread: 0 },
        duel: { ...content.balance.duel, k: 0, spread: 0 },
        middle: { ...content.balance.middle, attackMult: 0, healK: 0 },
        morale: { ...content.balance.morale, k: 0 },
        outcome: { ...content.balance.outcome, routAtOrBelow: 0 },
      },
    };
    const input: BattleInput = {
      a: army(
        [fieldUnit("a-init", "shield", "F1"), fieldUnit("a-pad", "priest", "M4")],
        [reserve("a-b1", "archer", 80, 50)],
      ),
      b: army([fieldUnit("b-f1", "shield", "F1", 70, 40), fieldUnit("b-pad", "priest", "M5")]),
    };
    const session = startBattle(input, tuned, createRng(1));
    findUnit(session.units, "a-init").initiative = true;

    stepRound(session, {
      substitutions: [{ side: "a", emptyCell: "B1", inReserveId: "a-b1" }],
    });
    expect(session.finished).toBe(false);
    expect(hits(session.events, "initiativeFire").some((event) => event.src === "a-b1")).toBe(
      false,
    );

    session.events = [];
    stepRound(session, {});
    expect(hits(session.events, "initiativeFire").some((event) => event.src === "a-b1")).toBe(true);
  });

  it("들어온 라운드에는 연대 커버를 받지도 주지도 않고, 다음 라운드부터는 준다", () => {
    const tuned: Content = {
      ...content,
      balance: {
        ...content.balance,
        damage: { ...content.balance.damage, hitSpread: 0 },
        duel: { ...content.balance.duel, k: 0, spread: 0 },
        middle: { ...content.balance.middle, attackMult: 0, healK: 0 },
        morale: { ...content.balance.morale, k: 0 },
        outcome: { ...content.balance.outcome, routAtOrBelow: 0 },
      },
    };

    // 주지 않음: 기존 대상 F2 옆에 새 부대가 들어와도 그 라운드 커버 평균에 안 넣는다.
    const giveInput: BattleInput = {
      a: army([fieldUnit("a-b1", "archer", "B1", 90, 50), fieldUnit("a-pad", "priest", "M4")]),
      b: army(
        [fieldUnit("b-f2", "shield", "F2", 70, 40), fieldUnit("b-pad", "priest", "M5")],
        [reserve("b-new", "shield", 70, 100)],
      ),
    };
    const giveSession = startBattle(giveInput, tuned, createRng(1));
    stepRound(giveSession, {
      substitutions: [{ side: "b", emptyCell: "F3", inReserveId: "b-new" }],
    });
    expect(giveSession.finished).toBe(false);
    const entryGive = hits(giveSession.events).filter(
      (event) => event.bypass && event.dst === "b-f2",
    );
    expect(entryGive.length).toBeGreaterThan(0);
    for (const event of entryGive) {
      expect(event.covered).toBe(0);
    }
    giveSession.events = [];
    stepRound(giveSession, {});
    expect(
      hits(giveSession.events).some(
        (event) => event.bypass && event.dst === "b-f2" && event.covered > 0,
      ),
    ).toBe(true);

    // 받지 않음: 새로 들어온 대상은 인접 커버 아군이 있어도 그 라운드에 커버를 못 받는다.
    const receiveInput: BattleInput = {
      a: army([fieldUnit("a-b1", "archer", "B1", 90, 50), fieldUnit("a-pad", "priest", "M4")]),
      b: army(
        [fieldUnit("b-cover", "shield", "F3", 70, 100), fieldUnit("b-pad", "priest", "M5")],
        [reserve("b-target", "shield", 70, 40)],
      ),
    };
    const receiveSession = startBattle(receiveInput, tuned, createRng(2));
    stepRound(receiveSession, {
      substitutions: [{ side: "b", emptyCell: "F2", inReserveId: "b-target" }],
    });
    const entryReceive = hits(receiveSession.events).filter(
      (event) => event.bypass && event.dst === "b-target",
    );
    expect(entryReceive.length).toBeGreaterThan(0);
    for (const event of entryReceive) {
      expect(event.covered).toBe(0);
    }
  });

  it("결투 승자를 빼면 그 레인의 주도권 사격이 멈춘다", () => {
    const tuned: Content = {
      ...content,
      balance: {
        ...content.balance,
        damage: { ...content.balance.damage, hitSpread: 0 },
        duel: { ...content.balance.duel, k: 0, spread: 0 },
        middle: { ...content.balance.middle, attackMult: 0, healK: 0 },
        morale: { ...content.balance.morale, k: 0 },
      },
    };
    const input: BattleInput = {
      a: army(
        [fieldUnit("a-f4", "shield", "F4"), fieldUnit("a-b4", "archer", "B4", 80, 50)],
        [reserve("r1", "shield")],
      ),
      b: army([fieldUnit("b-f4", "shield", "F4", 70, 40)]),
    };
    const session = startBattle(input, tuned, createRng(1));
    findUnit(session.units, "a-f4").initiative = true;

    stepRound(session, {});
    expect(hits(session.events, "initiativeFire").some((event) => event.src === "a-b4")).toBe(true);

    session.events = [];
    stepRound(session, {
      substitutions: [{ side: "a", outUnitId: "a-f4", inReserveId: "r1" }],
    });
    expect(hits(session.events, "initiativeFire").some((event) => event.src === "a-b4")).toBe(
      false,
    );
  });

  it("들어온 부대는 체력과 사기가 가득하다", () => {
    const quiet = quietContent(content);
    const input: BattleInput = {
      a: army([fieldUnit("a-f4", "shield", "F4", 70, 40)], [reserve("r1", "priest", 70, 40)]),
      b: army([fieldUnit("b-f5", "shield", "F5")]),
    };
    const session = startBattle(input, quiet, createRng(1));
    stepRound(session, {
      substitutions: [{ side: "a", outUnitId: "a-f4", inReserveId: "r1" }],
    });
    const incoming = findUnit(session.units, "r1");
    expect(incoming.hp).toBe(incoming.maxHp);
    expect(incoming.morale).toBeCloseTo(
      quiet.balance.unit.moraleBase + 40 * quiet.balance.unit.moralePerCohesion,
      4,
    );
  });

  it("교체 이벤트에 들어온 부대의 입장 시점 체력·사기가 실린다", () => {
    const quiet = quietContent(content);
    const input: BattleInput = {
      a: army([fieldUnit("a-f4", "shield", "F4", 70, 40)], [reserve("r1", "priest", 70, 40)]),
      b: army([fieldUnit("b-f5", "shield", "F5")]),
      recordEvents: true,
    };
    const session = startBattle(input, quiet, createRng(1));
    stepRound(session, {
      substitutions: [{ side: "a", outUnitId: "a-f4", inReserveId: "r1" }],
    });
    const sub = session.events.find((e) => e.t === "sub");
    expect(sub).toBeDefined();
    if (sub?.t !== "sub") return;
    const incoming = findUnit(session.units, "r1");
    expect(sub.maxHp).toBe(incoming.maxHp);
    expect(sub.hp).toBe(incoming.maxHp);
    expect(sub.morale).toBeCloseTo(
      quiet.balance.unit.moraleBase + 40 * quiet.balance.unit.moralePerCohesion,
      4,
    );
  });

  it("교체로 빠진 장군 부대는 사망 판정을 받지 않는다", () => {
    const quiet = quietContent(content);
    const input: BattleInput = {
      a: army(
        [
          fieldUnit("a-f4", "shield", "F4", 70, 50, { id: "gen-out", ability: 90 }),
          fieldUnit("a-m4", "priest", "M4"),
        ],
        [reserve("r1", "shield")],
      ),
      b: army([fieldUnit("b-f5", "shield", "F5")]),
    };
    const session = startBattle(input, quiet, createRng(1));
    stepRound(session, {
      substitutions: [{ side: "a", outUnitId: "a-f4", inReserveId: "r1" }],
    });
    expect(findUnit(session.units, "a-f4").alive).toBe(false);
    expect(session.fallenGenerals.some((item) => item.generalId === "gen-out")).toBe(false);
  });

  it("교체 없는 전투에서 T6의 결과가 바뀌지 않는다", () => {
    const input: BattleInput = {
      a: armyFromTactic(content, "bulwark", 70, 50),
      b: armyFromTactic(content, "wedge", 70, 50),
      recordEvents: true,
    };
    const first = simulateBattle(input, content, createRng(11));
    const session = startBattle(input, content, createRng(11));
    while (!isFinished(session)) {
      stepRound(session, {});
    }
    expect(finishBattle(session)).toEqual(first);
  });
});

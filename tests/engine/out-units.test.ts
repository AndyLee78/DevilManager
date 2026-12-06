import { describe, expect, it } from "vitest";
import { loadContent } from "@content/load";
import { finishBattle, isFinished, startBattle, stepRound } from "@engine/battle/simulate";
import type { BattleInput, CellId, TroopId, UnitInput } from "@engine/battle/types";
import { createRng } from "@engine/rng";

/** 3단계 T31: 전투 결과의 이탈 부대 목록. 공성 출전 명단에서 뺀다(기획서 13.4.1). */

const content = loadContent();

const CELLS: [CellId, TroopId][] = [
  ["F2", "shield"],
  ["F3", "shield"],
  ["F4", "shield"],
  ["F5", "shield"],
  ["F6", "shield"],
  ["M3", "priest"],
  ["M4", "priest"],
  ["M5", "priest"],
  ["B3", "archer"],
  ["B4", "archer"],
  ["B5", "archer"],
];

function side(prefix: string, ability: number, cohesion: number): UnitInput[] {
  return CELLS.map(([cell, troop]) => ({
    id: `${prefix}-${cell}`,
    troop,
    cell,
    ability,
    cohesion,
  }));
}

function input(recordEvents: boolean): BattleInput {
  return {
    a: { units: side("a", 75, 60), reserves: [] },
    b: { units: side("b", 45, 20), reserves: [] },
    recordEvents,
  };
}

function run(recordEvents: boolean, seed: number) {
  const session = startBattle(input(recordEvents), content, createRng(seed));
  while (!isFinished(session)) stepRound(session, {});
  return finishBattle(session);
}

describe("이탈 부대 목록 (작업 지시서 T31)", () => {
  it("out 이벤트의 부대와 같고, 이벤트를 기록하지 않아도 같다", () => {
    for (const seed of [1, 2, 3, 4, 5]) {
      const r = run(true, seed);
      const fromEvents = { a: [] as string[], b: [] as string[] };
      for (const e of r.events) {
        if (e.t === "out") fromEvents[e.unit.startsWith("a-") ? "a" : "b"].push(e.unit);
      }
      expect([...r.outUnits.a].sort()).toEqual(fromEvents.a.sort());
      expect([...r.outUnits.b].sort()).toEqual(fromEvents.b.sort());
      expect(r.outUnits.b.length).toBeGreaterThan(0);
      expect(run(false, seed).outUnits).toEqual(r.outUnits);
    }
  });

  it("살아남은 부대 수와 맞는다", () => {
    const r = run(false, 7);
    expect(CELLS.length - r.outUnits.a.length).toBe(r.survivors.a);
    expect(CELLS.length - r.outUnits.b.length).toBe(r.survivors.b);
  });

  it("교체로 나간 부대는 이탈이 아니다", () => {
    const base = input(true);
    const session = startBattle(
      {
        ...base,
        a: {
          units: base.a.units,
          reserves: [{ id: "a-r1", troop: "shield", cell: "F1", ability: 75, cohesion: 60 }],
        },
      },
      content,
      createRng(3),
    );
    stepRound(session, { substitutions: [{ side: "a", outUnitId: "a-F4", inReserveId: "a-r1" }] });
    while (!isFinished(session)) stepRound(session, {});
    const r = finishBattle(session);
    expect(session.units.find((u) => u.id === "a-F4")!.alive).toBe(false);
    expect(r.outUnits.a).not.toContain("a-F4");
  });
});

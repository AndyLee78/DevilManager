import { describe, expect, it } from "vitest";
import { loadContent } from "@content/load";
import { finishBattle, isFinished, startBattle, stepRound } from "@engine/battle/simulate";
import type { ArmyInput, BattleInput, CellId, TroopId, UnitInput } from "@engine/battle/types";
import { createRng } from "@engine/rng";

/** T124: 부대 입력의 이탈하는 사기와 피해 배율, 결과의 출전·잔존 명단(데이터 명세 4.1). */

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

function army(prefix: string, over: Partial<UnitInput> = {}, reserves = 0): ArmyInput {
  const make = (cell: CellId, troop: TroopId, id: string): UnitInput => ({
    id: `${prefix}-${id}`,
    troop,
    cell,
    ability: 60,
    cohesion: 50,
    general: { id: `${prefix}-g-${id}`, ability: 60 },
    ...over,
  });
  return {
    units: CELLS.map(([cell, troop]) => make(cell, troop, cell)),
    reserves: Array.from({ length: reserves }, (_, i) => make("B4", "shield", `r${i}`)),
  };
}
const start = (input: BattleInput, seed = 1) => startBattle(input, content, createRng(seed));

function run(input: BattleInput, seed = 1) {
  const s = start(input, seed);
  while (!isFinished(s)) stepRound(s, {});
  return finishBattle(s);
}

describe("비워 두면", () => {
  it("기본값(이탈 0, 배율 1)을 넣은 전투와 결과가 똑같다", () => {
    for (const seed of [1, 2, 3]) {
      const plain = run({ a: army("a"), b: army("b") }, seed);
      const filled = { breakMorale: 0, damageMult: 1, rankBonus: 0 };
      expect(run({ a: army("a", filled), b: army("b", filled) }, seed)).toEqual(plain);
    }
  });
});

describe("이탈하는 사기", () => {
  /** 첫 라운드 뒤 a 부대의 사기가 0과 −5 사이가 되도록 시작 사기를 낮춘다. */
  function afterFirst(breakMorale: number | undefined) {
    const over = breakMorale === undefined ? {} : { breakMorale };
    const s = start({ a: army("a", over), b: army("b") });
    for (const u of s.units) {
      u.hp = u.maxHp = 1e9;
      if (u.side === "a") u.morale = -3;
    }
    stepRound(s, {});
    return s.units.filter((u) => u.side === "a");
  }

  it("−5면 사기가 0과 −5 사이일 때 남고, 비우면 이탈한다", () => {
    expect(afterFirst(undefined).every((u) => !u.alive)).toBe(true);
    const held = afterFirst(-5);
    expect(held.every((u) => u.alive && u.morale > -5 && u.morale < 0)).toBe(true);
  });

  it("그 선에 닿으면 이탈하고, 이탈 명단에 든다", () => {
    const s = start({ a: army("a", { breakMorale: -5 }), b: army("b") });
    for (const u of s.units) if (u.id === "a-F4") u.morale = -5;
    stepRound(s, {});
    expect(s.units.find((u) => u.id === "a-F4")!.alive).toBe(false);
    while (!isFinished(s)) stepRound(s, {});
    expect(finishBattle(s).outUnits.a).toContain("a-F4");
  });
});

describe("피해 배율", () => {
  function firstRound(damageMult?: number) {
    const over = damageMult === undefined ? {} : { damageMult };
    const s = start({ a: army("a", over), b: army("b"), recordEvents: true });
    stepRound(s, { middleDirectives: { M3: "attack", M4: "attack", M5: "attack" } });
    return s;
  }
  type Hit = { t: "hit"; src: string; amount: number; phase: string };
  const hits = (s: ReturnType<typeof firstRound>, side: string) =>
    (s.events as unknown as Hit[]).filter((e) => e.t === "hit" && e.src.startsWith(`${side}-`));

  it("사격, 전열, 중열의 피해가 모두 배율만큼 늘고, 적이 주는 피해는 그대로다", () => {
    const [plain, strong] = [firstRound(), firstRound(1.1)];
    const [before, after] = [hits(plain, "a"), hits(strong, "a")];
    expect(new Set(before.map((h) => h.phase)).size).toBeGreaterThanOrEqual(3);
    expect(after.map((h) => h.src)).toEqual(before.map((h) => h.src));
    after.forEach((h, i) => {
      expect(h.amount).toBeCloseTo(before[i]!.amount * 1.1, 8);
    });
    expect(hits(strong, "b")).toEqual(hits(plain, "b"));
  });

  it("결투에는 들지 않는다", () => {
    const [plain, strong] = [firstRound(), firstRound(2)];
    expect(plain.duels.length).toBeGreaterThan(0);
    expect(strong.duels).toEqual(plain.duels);
  });

  it("공성에서 성문에 주는 피해도 는다", () => {
    const siege = { gateHp: 1e9, wall: 20, defenderThrMult: 1, gateDamageRatio: 0.5 };
    const gate = (damageMult: number) => {
      const s = start({ a: army("a"), b: army("b", { damageMult }), siege });
      stepRound(s, {});
      return siege.gateHp - s.siege!.gateHp;
    };
    expect(gate(1.1)).toBeCloseTo(gate(1) * 1.1, 4);
  });
});

describe("출전과 잔존 명단", () => {
  it("교체로 들어온 예비대는 들고, 쓰이지 않은 예비대와 교체로 나간 부대는 남은 부대가 아니다", () => {
    const s = start({ a: army("a", {}, 2), b: army("b") });
    stepRound(s, {
      substitutions: [{ side: "a", outUnitId: "a-B4", inReserveId: "a-r0" }],
    });
    while (!isFinished(s)) stepRound(s, {});
    const r = finishBattle(s);
    expect(r.fielded.a).toContain("a-r0");
    expect(r.fielded.a).toContain("a-B4");
    expect(r.fielded.a).not.toContain("a-r1");
    expect(r.stood.a).not.toContain("a-B4");
    for (const side of ["a", "b"] as const) {
      expect(r.stood[side]).toHaveLength(r.survivors[side]);
      expect(r.stood[side].filter((id) => r.outUnits[side].includes(id))).toEqual([]);
    }
  });
});

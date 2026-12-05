import { describe, expect, it } from "vitest";
import { loadContent } from "@content/load";
import { lateOutcome, routWinner, shouldStopForEqualRout } from "@engine/battle/outcome";
import type { BattleUnit, CellId, Side, StatBlock, StatId, TroopId } from "@engine/battle/types";

const STATS: readonly StatId[] = ["hp", "def", "thr", "atk", "crit", "mind", "spd", "sup"];

function stats(overrides: Partial<StatBlock> = {}): StatBlock {
  const block = { hp: 100, def: 50, thr: 50, atk: 50, crit: 0, mind: 50, spd: 50, sup: 50 };
  for (const stat of STATS) {
    const value = overrides[stat];
    if (value !== undefined) {
      block[stat] = value;
    }
  }
  return block;
}

function unit(
  id: string,
  side: Side,
  cell: CellId,
  overrides: Omit<Partial<BattleUnit>, "eff"> & { eff?: Partial<StatBlock> } = {},
): BattleUnit {
  const eff = stats(overrides.eff);
  return {
    id,
    side,
    troop: (overrides.troop ?? "shield") as TroopId,
    cell,
    cohesion: overrides.cohesion ?? 50,
    eff,
    duelEff: stats(),
    maxHp: overrides.maxHp ?? 100,
    hp: overrides.hp ?? overrides.maxHp ?? 100,
    morale: overrides.morale ?? 80,
    alive: overrides.alive ?? true,
    initiative: overrides.initiative ?? false,
    stunned: overrides.stunned ?? false,
    leadBonus: overrides.leadBonus ?? 0,
    generalId: overrides.generalId,
  };
}

describe("승패 판정", () => {
  const balance = loadContent().balance;

  it("패주 임계에서 인원이 다르면 많은 쪽이 rout로 이긴다", () => {
    const units = [
      unit("a1", "a", "F4"),
      unit("a2", "a", "M4"),
      unit("a3", "a", "B4"),
      unit("a4", "a", "F5"),
      unit("a5", "a", "M5"),
      unit("b1", "b", "F4"),
      unit("b2", "b", "M4"),
      unit("b3", "b", "B4"),
      unit("b4", "b", "F5", { alive: false }),
    ];
    expect(routWinner(units, balance)).toEqual({
      winner: "a",
      reason: "rout",
      survivors: { a: 5, b: 3 },
    });
  });

  it("양쪽이 같은 수로 임계 이하면 즉시 rout하지 않고 후속 판정으로 간다", () => {
    const units = [
      unit("a1", "a", "F4"),
      unit("a2", "a", "M4"),
      unit("a3", "a", "B4"),
      unit("a4", "a", "F5"),
      unit("b1", "b", "F4"),
      unit("b2", "b", "M4"),
      unit("b3", "b", "B4"),
      unit("b4", "b", "F5"),
    ];
    expect(routWinner(units, balance)).toBeUndefined();
    expect(shouldStopForEqualRout(units, balance)).toBe(true);
  });

  it("전열 레인 수가 많은 쪽이 frontLanes로 이긴다", () => {
    const units = [
      unit("a1", "a", "F3"),
      unit("a2", "a", "F4"),
      unit("b1", "b", "F4"),
      unit("b2", "b", "M4"),
    ];
    expect(lateOutcome(units)).toEqual({
      winner: "a",
      reason: "frontLanes",
      survivors: { a: 2, b: 2 },
    });
  });

  it("전열 레인 수가 같으면 체력 합이 큰 쪽이 hpSum으로 이긴다", () => {
    const units = [
      unit("a1", "a", "F4", { hp: 80, maxHp: 100 }),
      unit("b1", "b", "F4", { hp: 50, maxHp: 100 }),
    ];
    expect(lateOutcome(units)).toEqual({
      winner: "a",
      reason: "hpSum",
      survivors: { a: 1, b: 1 },
    });
  });

  it("전열 레인 수와 체력 합이 같으면 a가 defenderTie로 이긴다", () => {
    const units = [
      unit("a1", "a", "F4", { hp: 40, maxHp: 100 }),
      unit("a2", "a", "M4", { hp: 40, maxHp: 100 }),
      unit("b1", "b", "F4", { hp: 40, maxHp: 100 }),
      unit("b2", "b", "M4", { hp: 40, maxHp: 100 }),
    ];
    expect(lateOutcome(units)).toEqual({
      winner: "a",
      reason: "defenderTie",
      survivors: { a: 2, b: 2 },
    });
  });

  it("체력 합은 음수 hp를 0으로 친다", () => {
    const units = [
      unit("a1", "a", "F4", { hp: -20, maxHp: 100 }),
      unit("b1", "b", "F4", { hp: 10, maxHp: 100 }),
    ];
    expect(lateOutcome(units)).toEqual({
      winner: "b",
      reason: "hpSum",
      survivors: { a: 1, b: 1 },
    });
  });
});

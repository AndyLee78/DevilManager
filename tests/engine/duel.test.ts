import { describe, expect, it } from "vitest";
import { loadContent } from "@content/load";
import { resolveDuels } from "@engine/battle/duel";
import type {
  BattleEvent,
  BattleUnit,
  CellId,
  Side,
  StatBlock,
  StatId,
} from "@engine/battle/types";
import { createRng } from "@engine/rng";

const STATS: readonly StatId[] = ["hp", "def", "thr", "atk", "crit", "mind", "spd", "sup"];

function stats(overrides: Partial<StatBlock> = {}): StatBlock {
  const block = { hp: 0, def: 0, thr: 0, atk: 0, crit: 0, mind: 0, spd: 0, sup: 0 };
  for (const stat of STATS) {
    const value = overrides[stat];
    if (value !== undefined) {
      block[stat] = value;
    }
  }
  return block;
}

function fighter(
  id: string,
  side: Side,
  cell: CellId,
  duel: Partial<StatBlock>,
  maxHp = 200,
): BattleUnit {
  return {
    id,
    side,
    troop: "shield",
    cell,
    cohesion: 50,
    eff: stats(),
    duelEff: stats(duel),
    maxHp,
    hp: maxHp,
    morale: 80,
    alive: true,
    initiative: false,
    stunned: false,
    leadBonus: 0,
  };
}

describe("겹침 결투", () => {
  const balance = {
    ...loadContent().balance,
    duel: { ...loadContent().balance.duel, spread: 0 },
  };

  it("결투 능력이 같으면 무승부이고 양쪽이 최대 체력의 0.1을 잃는다", () => {
    const a = fighter("a", "a", "F4", { thr: 50, def: 50 });
    const b = fighter("b", "b", "F4", { thr: 50, def: 50 });
    const events: BattleEvent[] = [];
    resolveDuels([a, b], balance, createRng(1), events);

    expect(a.hp).toBeCloseTo(a.maxHp * (1 - balance.duel.drawHpRatio), 4);
    expect(b.hp).toBeCloseTo(b.maxHp * (1 - balance.duel.drawHpRatio), 4);
    expect(a.initiative).toBe(false);
    expect(b.initiative).toBe(false);
    expect(a.stunned).toBe(false);
    expect(b.stunned).toBe(false);
    expect(events[0]).toMatchObject({ t: "duel", result: "draw", rout: false });
  });

  it("A/D가 1.6배 이상이면 압승이고 승자에게만 주도권이 붙는다", () => {
    const a = fighter("a", "a", "F4", { thr: 80, def: 50 });
    const b = fighter("b", "b", "F4", { thr: 31.25, def: 50 });
    resolveDuels([a, b], balance, createRng(1), []);

    expect(a.initiative).toBe(true);
    expect(b.initiative).toBe(false);
    expect(b.stunned).toBe(true);
    expect(a.stunned).toBe(false);
    expect(a.hp).toBe(a.maxHp);
    expect(b.hp).toBeCloseTo(b.maxHp * (1 - balance.duel.lossHpRatio), 4);
  });

  it("중열 칸은 mind 대 sup으로 결투한다", () => {
    const a = fighter("a", "a", "M4", { mind: 80, sup: 50, thr: 40, def: 40 });
    const b = fighter("b", "b", "M4", { mind: 31.25, sup: 50, thr: 40, def: 40 });
    resolveDuels([a, b], balance, createRng(1), []);

    expect(a.initiative).toBe(true);
    expect(b.initiative).toBe(false);
    expect(b.stunned).toBe(true);
    expect(b.hp).toBeCloseTo(b.maxHp * (1 - balance.duel.lossHpRatio), 4);
  });
});

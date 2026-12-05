import { describe, expect, it } from "vitest";
import { loadContent } from "@content/load";
import { damage, runRound } from "@engine/battle/round";
import type {
  BattleEvent,
  BattleUnit,
  CellId,
  RoundState,
  Side,
  StatBlock,
  StatId,
  TroopId,
} from "@engine/battle/types";
import { createRng } from "@engine/rng";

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
    maxHp: overrides.maxHp ?? 200,
    hp: overrides.hp ?? overrides.maxHp ?? 200,
    morale: overrides.morale ?? 80,
    alive: overrides.alive ?? true,
    initiative: overrides.initiative ?? false,
    stunned: overrides.stunned ?? false,
    leadBonus: overrides.leadBonus ?? 0,
    generalId: overrides.generalId,
  };
}

function deterministicBalance() {
  const balance = loadContent().balance;
  return {
    ...balance,
    damage: { ...balance.damage, hitSpread: 0 },
  };
}

function state(units: BattleUnit[], recordEvents = true): RoundState {
  return { round: 0, units, events: [], recordEvents };
}

function hits(events: BattleEvent[], phase?: string): Extract<BattleEvent, { t: "hit" }>[] {
  return events.filter(
    (event): event is Extract<BattleEvent, { t: "hit" }> =>
      event.t === "hit" && (phase === undefined || event.phase === phase),
  );
}

describe("라운드 기준 동작", () => {
  const balance = deterministicBalance();

  it("주도권 사격은 결투 승자가 살아 있는 동안 매 라운드 일어난다", () => {
    const archer = unit("a-b", "a", "B4", { troop: "archer", eff: { atk: 60, crit: 0 } });
    const front = unit("a-f", "a", "F4", { initiative: true });
    const target = unit("b-f", "b", "F4", { eff: { def: 40 } });
    const roundState = state([archer, front, target]);

    runRound(roundState, {}, balance, createRng(1));
    expect(hits(roundState.events, "initiativeFire")).toHaveLength(1);

    roundState.events = [];
    runRound(roundState, {}, balance, createRng(2));
    expect(hits(roundState.events, "initiativeFire")).toHaveLength(1);

    front.alive = false;
    roundState.events = [];
    runRound(roundState, {}, balance, createRng(3));
    expect(hits(roundState.events, "initiativeFire")).toHaveLength(0);
  });

  it("+15%는 결투에서 이긴 그 부대의 피해에만 붙는다", () => {
    const winner = unit("a-win", "a", "B4", {
      troop: "archer",
      initiative: true,
      eff: { atk: 60, crit: 0 },
    });
    const other = unit("a-other", "a", "B3", {
      troop: "archer",
      initiative: false,
      eff: { atk: 60, crit: 0 },
    });
    const frontWin = unit("a-f4", "a", "F4");
    const allyInit = unit("a-f3", "a", "F3", { initiative: true });
    const targetWin = unit("b-f4", "b", "F4", { eff: { def: 40 } });
    const targetOther = unit("b-f3", "b", "F3", { eff: { def: 40 } });
    const roundState = state([winner, other, frontWin, allyInit, targetWin, targetOther]);
    runRound(roundState, {}, balance, createRng(1));

    const base = damage(60, 40, 1, balance);
    const winnerHit = hits(roundState.events, "rangedFire").find((event) => event.src === "a-win");
    const otherHit = hits(roundState.events, "rangedFire").find((event) => event.src === "a-other");
    expect(winnerHit?.amount).toBeCloseTo(base * (1 + balance.duel.initiativeBonus), 4);
    expect(otherHit?.amount).toBeCloseTo(base, 4);
  });

  it("우회 사격에는 견제와 주도권이 붙지 않고 연대 커버만 붙는다", () => {
    const shooter = unit("a-b", "a", "B1", {
      troop: "archer",
      initiative: true,
      eff: { atk: 80, crit: 0 },
    });
    const target = unit("b-f", "b", "F2", { eff: { def: 40 }, cohesion: 50 });
    const coverAlly = unit("b-cover", "b", "F3", { cohesion: 50 });
    const roundState = state([shooter, target, coverAlly]);
    runRound(roundState, {}, balance, createRng(1));

    const bypassHits = hits(roundState.events).filter((event) => event.bypass);
    expect(bypassHits.length).toBeGreaterThan(0);
    const base = damage(80, 40, 1, balance);
    const expectedPreCover = base * balance.ranged.mobileBypassEff;
    const cover = Math.min(balance.cohesion.coverCap, 50 / balance.cohesion.coverDivisor);
    for (const event of bypassHits) {
      expect(event.amount).toBeCloseTo(expectedPreCover * (1 - cover), 4);
      expect(event.covered).toBeCloseTo(expectedPreCover * cover, 4);
      expect(event.amount).not.toBeCloseTo(
        expectedPreCover *
          balance.ranged.harassEff *
          (1 + balance.duel.initiativeBonus) *
          (1 - cover),
        4,
      );
    }
  });

  it("대상 찾기는 alive만 보고, 체력이 0 아래인 부대도 피해를 흡수한다", () => {
    const shooter = unit("a-b", "a", "B4", { troop: "archer", eff: { atk: 70, crit: 0 } });
    const deadFront = unit("b-f", "b", "F4", { hp: -10, maxHp: 200, eff: { def: 40 } });
    const back = unit("b-b", "b", "B4", { troop: "archer", eff: { def: 40, atk: 1, crit: 0 } });
    const beforeBack = back.hp;
    const roundState = state([shooter, deadFront, back]);
    runRound(roundState, {}, balance, createRng(1));

    expect(hits(roundState.events).some((event) => event.dst === "b-f")).toBe(true);
    expect(hits(roundState.events).some((event) => event.dst === "b-b")).toBe(false);
    expect(back.hp).toBe(beforeBack);
    expect(deadFront.hp).toBeLessThan(-10);
  });

  it("하이브리드 전열 돌격은 같은 레인이 비어 있을 때만이고 중앙 쪽 전열은 치지 못한다", () => {
    const charger = unit("a-f", "a", "F1", { troop: "shield", eff: { thr: 80 } });
    const enemyFront = unit("b-f", "b", "F2", { eff: { def: 40 } });
    const enemyMid = unit("b-m", "b", "M2", { eff: { def: 40 } });
    const beforeFront = enemyFront.hp;
    const roundState = state([charger, enemyFront, enemyMid]);
    runRound(roundState, {}, balance, createRng(1));

    expect(hits(roundState.events, "frontClash").some((event) => event.dst === "b-m")).toBe(true);
    expect(hits(roundState.events, "frontClash").some((event) => event.dst === "b-f")).toBe(false);
    expect(enemyFront.hp).toBe(beforeFront);
    expect(enemyMid.hp).toBeLessThan(enemyMid.maxHp);
  });

  it("중열 치유는 공격 적용 뒤에 들어가고, 살아 있는 전열만 고친다", () => {
    const priest = unit("a-m", "a", "M4", {
      troop: "priest",
      eff: { sup: 80, mind: 40 },
      maxHp: 200,
    });
    const front = unit("a-f", "a", "F4", {
      maxHp: 200,
      hp: 120,
      morale: 200,
      eff: { def: 40, thr: 1, mind: 300 },
    });
    const enemy = unit("b-f", "b", "F4", { eff: { thr: 60, def: 500 }, maxHp: 300, hp: 300 });
    const roundState = state([priest, front, enemy]);
    const hpBefore = front.hp;
    runRound(roundState, { middleDirectives: { M4: "heal" } }, balance, createRng(1));

    const clashHit = hits(roundState.events, "frontClash").find((event) => event.dst === "a-f");
    const heal = roundState.events.find(
      (event): event is Extract<BattleEvent, { t: "heal" }> =>
        event.t === "heal" && event.dst === "a-f",
    );
    expect(clashHit).toBeDefined();
    expect(heal).toBeDefined();
    expect(front.hp).toBeCloseTo(hpBefore - (clashHit?.amount ?? 0) + (heal?.amount ?? 0), 4);
    expect(front.hp).toBeGreaterThan(0);
    expect(front.alive).toBe(true);
  });

  it("같은 라운드에 전열 hp가 0 이하가 되면 사제대가 치유하지 않고 사기 단계에서 이탈한다", () => {
    const priest = unit("a-m", "a", "M4", {
      troop: "priest",
      eff: { sup: 80, mind: 40 },
      maxHp: 200,
    });
    const front = unit("a-f", "a", "F4", {
      maxHp: 100,
      hp: 100,
      morale: 200,
      eff: { def: 10, thr: 1, mind: 300 },
    });
    const enemy = unit("b-f", "b", "F4", { eff: { thr: 90, def: 500 }, maxHp: 300, hp: 300 });
    const roundState = state([priest, front, enemy]);
    runRound(roundState, { middleDirectives: { M4: "heal" } }, balance, createRng(1));

    const clashHit = hits(roundState.events, "frontClash").find((event) => event.dst === "a-f");
    expect(clashHit).toBeDefined();
    expect((clashHit?.amount ?? 0) >= 100).toBe(true);
    expect(roundState.events.some((event) => event.t === "heal" && event.dst === "a-f")).toBe(
      false,
    );
    expect(front.hp).toBeLessThanOrEqual(0);
    expect(front.alive).toBe(false);
    expect(
      roundState.events.some(
        (event) => event.t === "out" && event.unit === "a-f" && event.cause === "hp",
      ),
    ).toBe(true);
  });

  it("사기 하락은 치유 전의 받은 피해로 계산한다", () => {
    const front = unit("a-f", "a", "F4", {
      maxHp: 100,
      hp: 20,
      morale: 80,
      eff: { def: 20, mind: 0 },
    });
    const priest = unit("a-m", "a", "M4", {
      troop: "priest",
      eff: { sup: 100 },
      maxHp: 200,
    });
    const enemy = unit("b-f", "b", "F4", { eff: { thr: 80 }, maxHp: 300, hp: 300 });
    const roundState = state([front, priest, enemy]);
    const hpBefore = front.hp;
    runRound(roundState, { middleDirectives: { M4: "heal" } }, balance, createRng(1));

    const hitSum = hits(roundState.events)
      .filter((event) => event.dst === "a-f")
      .reduce((sum, event) => sum + event.amount, 0);
    const healSum = roundState.events
      .filter((event): event is Extract<BattleEvent, { t: "heal" }> => event.t === "heal")
      .filter((event) => event.dst === "a-f")
      .reduce((sum, event) => sum + event.amount, 0);
    expect(front.hp).toBeCloseTo(hpBefore - hitSum + healSum, 4);

    const expectedLoss =
      (hitSum / front.maxHp) *
      balance.morale.k *
      Math.max(balance.morale.mindFloor, 1 - front.eff.mind / balance.morale.mindDivisor);
    const moraleEvent = roundState.events.find(
      (event): event is Extract<BattleEvent, { t: "morale" }> =>
        event.t === "morale" && event.unit === "a-f" && event.cause === "damage",
    );
    expect(moraleEvent?.delta).toBeCloseTo(-expectedLoss, 4);
  });

  it("사기 단계의 이탈은 한 번만 연쇄한다", () => {
    const first = unit("a1", "a", "F4", { hp: 0, maxHp: 100, morale: 10 });
    const second = unit("a2", "a", "M4", {
      troop: "priest",
      hp: 50,
      maxHp: 100,
      morale: balance.morale.sameLaneOut,
      eff: { mind: 1, sup: 1 },
    });
    const third = unit("a3", "a", "B4", {
      troop: "archer",
      hp: 50,
      maxHp: 100,
      morale: balance.morale.sameLaneOut + 1,
      eff: { atk: 1, crit: 0 },
    });
    const enemy = unit("b-f", "b", "F5", { maxHp: 500, hp: 500, eff: { def: 500 } });
    const roundState = state([first, second, third, enemy]);
    runRound(roundState, { middleDirectives: { M4: "attack" } }, balance, createRng(1));

    expect(first.alive).toBe(false);
    expect(second.alive).toBe(false);
    expect(third.alive).toBe(true);
    expect(third.morale).toBeCloseTo(1, 4);
  });

  it("한 라운드 hit·heal 합계가 부대 체력 변화와 맞는다", () => {
    const units = [
      unit("a-f", "a", "F4", { maxHp: 200, hp: 200, eff: { thr: 70, def: 50 } }),
      unit("a-m", "a", "M4", {
        troop: "priest",
        maxHp: 180,
        hp: 180,
        eff: { mind: 40, sup: 60, def: 40 },
      }),
      unit("a-b", "a", "B4", {
        troop: "archer",
        maxHp: 160,
        hp: 160,
        eff: { atk: 70, crit: 0, def: 30 },
      }),
      unit("b-f", "b", "F4", { maxHp: 200, hp: 200, eff: { thr: 60, def: 50 } }),
      unit("b-m", "b", "M4", {
        troop: "priest",
        maxHp: 180,
        hp: 180,
        eff: { mind: 40, sup: 60, def: 40 },
      }),
      unit("b-b", "b", "B4", {
        troop: "archer",
        maxHp: 160,
        hp: 160,
        eff: { atk: 65, crit: 0, def: 30 },
      }),
    ];
    const before = Object.fromEntries(units.map((item) => [item.id, item.hp]));
    const roundState = state(units);
    runRound(roundState, {}, balance, createRng(11));

    for (const item of units) {
      const hitSum = hits(roundState.events)
        .filter((event) => event.dst === item.id)
        .reduce((sum, event) => sum + event.amount, 0);
      const healSum = roundState.events
        .filter((event): event is Extract<BattleEvent, { t: "heal" }> => event.t === "heal")
        .filter((event) => event.dst === item.id)
        .reduce((sum, event) => sum + event.amount, 0);
      const start = before[item.id];
      expect(start).toBeDefined();
      if (start === undefined) {
        continue;
      }
      expect(item.hp).toBeCloseTo(start - hitSum + healSum, 4);
    }
  });
});

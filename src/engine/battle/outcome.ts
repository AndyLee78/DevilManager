import type { Balance, BattleUnit, EndReason, SiegeState, Side } from "./types";

export interface OutcomeDecision {
  winner: Side;
  reason: EndReason;
  survivors: Record<Side, number>;
}

/**
 * 데이터 명세 8.2: 우두머리가 있는 진영은 그 부대가 alive가 아니면 진다. 패주 판정보다 먼저다.
 * 교체로 빠진 우두머리도 alive가 아니므로 진다. 양쪽 우두머리가 함께 쓰러지면 늦은 판정으로 넘긴다(Q-004).
 */
export function bossWinner(
  units: readonly BattleUnit[],
  bossIds: Partial<Record<Side, string>>,
): OutcomeDecision | undefined {
  const down = (side: Side): boolean => {
    const id = bossIds[side];
    if (id === undefined) {
      return false;
    }
    const boss = units.find((unit) => unit.id === id && unit.side === side);
    return boss === undefined || !boss.alive;
  };
  const aDown = down("a");
  const bDown = down("b");
  if (aDown === bDown) {
    return aDown ? lateOutcome(units) : undefined;
  }
  return { winner: aDown ? "b" : "a", reason: "bossDown", survivors: countAlive(units) };
}

/** 데이터 명세 9.2: 라운드 끝에 성문이 0 이하이면 공격 측(b)이 이긴다. 패주 판정보다 먼저다. */
export function gateWinner(
  units: readonly BattleUnit[],
  siege: SiegeState | undefined,
): OutcomeDecision | undefined {
  if (siege === undefined || siege.gateHp > 0) {
    return undefined;
  }
  return { winner: "b", reason: "gateBroken", survivors: countAlive(units) };
}

/** 데이터 명세 9.2: 공성에서 성문도 패주도 없이 끝나면 다른 판정 없이 수비 측(a)이 이긴다. */
export function siegeHeld(units: readonly BattleUnit[]): OutcomeDecision {
  return { winner: "a", reason: "siegeHeld", survivors: countAlive(units) };
}

/** 패주 인원 차로 즉시 끝나는 경우. 동수이거나 임계 밖이면 undefined. */
export function routWinner(
  units: readonly BattleUnit[],
  balance: Balance,
): OutcomeDecision | undefined {
  const survivors = countAlive(units);
  const threshold = balance.outcome.routAtOrBelow;
  if (survivors.a > threshold && survivors.b > threshold) {
    return undefined;
  }
  if (survivors.a === survivors.b) {
    return undefined;
  }
  return {
    winner: survivors.a > survivors.b ? "a" : "b",
    reason: "rout",
    survivors,
  };
}

/** 전열 레인 수 → 체력 합 → 수비 측 동률. */
export function lateOutcome(units: readonly BattleUnit[]): OutcomeDecision {
  const survivors = countAlive(units);
  const aFront = frontLanes(units, "a");
  const bFront = frontLanes(units, "b");
  if (aFront !== bFront) {
    return {
      winner: aFront > bFront ? "a" : "b",
      reason: "frontLanes",
      survivors,
    };
  }
  const aHp = hpSum(units, "a");
  const bHp = hpSum(units, "b");
  if (aHp !== bHp) {
    return {
      winner: aHp > bHp ? "a" : "b",
      reason: "hpSum",
      survivors,
    };
  }
  return {
    winner: "a",
    reason: "defenderTie",
    survivors,
  };
}

export function shouldStopForEqualRout(units: readonly BattleUnit[], balance: Balance): boolean {
  const survivors = countAlive(units);
  const threshold = balance.outcome.routAtOrBelow;
  return (survivors.a <= threshold || survivors.b <= threshold) && survivors.a === survivors.b;
}

export function countAlive(units: readonly BattleUnit[]): Record<Side, number> {
  let a = 0;
  let b = 0;
  for (const unit of units) {
    if (!unit.alive) {
      continue;
    }
    if (unit.side === "a") {
      a += 1;
    } else {
      b += 1;
    }
  }
  return { a, b };
}

function frontLanes(units: readonly BattleUnit[], side: Side): number {
  const lanes = new Set<number>();
  for (const unit of units) {
    if (!unit.alive || unit.side !== side || unit.cell[0] !== "F") {
      continue;
    }
    lanes.add(Number(unit.cell.slice(1)));
  }
  return lanes.size;
}

function hpSum(units: readonly BattleUnit[], side: Side): number {
  let sum = 0;
  for (const unit of units) {
    if (!unit.alive || unit.side !== side) {
      continue;
    }
    sum += Math.max(unit.hp, 0);
  }
  return sum;
}

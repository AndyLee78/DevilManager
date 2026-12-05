import type { Balance, BattleUnit, EndReason, Side } from "./types";

export interface OutcomeDecision {
  winner: Side;
  reason: EndReason;
  survivors: Record<Side, number>;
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

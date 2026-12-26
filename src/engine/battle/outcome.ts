import type { Balance, BattleInput, BattleUnit, EndReason, SiegeState, Side } from "./types";

/** 승패를 가르는 데 쓰는 부대의 값. 전황판(T90)은 재생 중인 부대로 같은 판정을 부른다. */
export type OutcomeUnit = Pick<BattleUnit, "id" | "side" | "cell" | "hp" | "alive">;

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
  units: readonly OutcomeUnit[],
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
  units: readonly OutcomeUnit[],
  siege: SiegeState | undefined,
): OutcomeDecision | undefined {
  if (siege === undefined || siege.gateHp > 0) {
    return undefined;
  }
  return { winner: "b", reason: "gateBroken", survivors: countAlive(units) };
}

/** 데이터 명세 9.2: 공성에서 성문도 패주도 없이 끝나면 다른 판정 없이 수비 측(a)이 이긴다. */
export function siegeHeld(units: readonly OutcomeUnit[]): OutcomeDecision {
  return { winner: "a", reason: "siegeHeld", survivors: countAlive(units) };
}

/** 진영마다의 패주 기준. 군대 입력에 없으면 balance의 값이다(데이터 명세 9.2.1). */
export type RoutLimits = Record<Side, number>;

export function routLimits(
  input: Record<Side, Pick<BattleInput["a"], "routAtOrBelow">>,
  balance: Balance,
): RoutLimits {
  const base = balance.outcome.routAtOrBelow;
  return { a: input.a.routAtOrBelow ?? base, b: input.b.routAtOrBelow ?? base };
}

function defaultLimits(balance: Balance): RoutLimits {
  return { a: balance.outcome.routAtOrBelow, b: balance.outcome.routAtOrBelow };
}

/**
 * 패주로 즉시 끝나는 경우. 한쪽만 기준 이하이면 그쪽이 지고, 둘 다면 남은 수가 많은 쪽이 이긴다.
 * 둘 다 기준 이하이면서 동수이거나, 둘 다 기준 밖이면 undefined.
 */
export function routWinner(
  units: readonly OutcomeUnit[],
  balance: Balance,
  limits: RoutLimits = defaultLimits(balance),
): OutcomeDecision | undefined {
  const survivors = countAlive(units);
  const aRouted = survivors.a <= limits.a;
  const bRouted = survivors.b <= limits.b;
  if (!aRouted && !bRouted) {
    return undefined;
  }
  if (aRouted && bRouted && survivors.a === survivors.b) {
    return undefined;
  }
  const aWins = aRouted === bRouted ? survivors.a > survivors.b : bRouted;
  return {
    winner: aWins ? "a" : "b",
    reason: "rout",
    survivors,
  };
}

/** 전열 레인 수 → 체력 합 → 수비 측 동률. */
export function lateOutcome(units: readonly OutcomeUnit[]): OutcomeDecision {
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

export function shouldStopForEqualRout(
  units: readonly OutcomeUnit[],
  balance: Balance,
  limits: RoutLimits = defaultLimits(balance),
): boolean {
  const survivors = countAlive(units);
  return survivors.a <= limits.a && survivors.b <= limits.b && survivors.a === survivors.b;
}

export function countAlive(units: readonly OutcomeUnit[]): Record<Side, number> {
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

/** 전열에 살아 있는 부대가 선 레인 수. */
export function frontLanes(units: readonly OutcomeUnit[], side: Side): number {
  const lanes = new Set<number>();
  for (const unit of units) {
    if (!unit.alive || unit.side !== side || unit.cell[0] !== "F") {
      continue;
    }
    lanes.add(Number(unit.cell.slice(1)));
  }
  return lanes.size;
}

/** 살아 있는 부대의 남은 체력 합. */
export function hpSum(units: readonly OutcomeUnit[], side: Side): number {
  let sum = 0;
  for (const unit of units) {
    if (!unit.alive || unit.side !== side) {
      continue;
    }
    sum += Math.max(unit.hp, 0);
  }
  return sum;
}

/**
 * 지금 전투를 끝내고 판정하면 나올 결과. 라운드 끝 판정과 같은 순서이고, 마지막 라운드가 끝난 것으로 본다.
 * 앞으로의 예측이 아니다. 전투 진행은 부르지 않고 화면(T90)이 읽는다.
 */
export function standingOutcome(
  units: readonly OutcomeUnit[],
  balance: Balance,
  bossIds: Partial<Record<Side, string>>,
  siege: SiegeState | undefined,
  limits: RoutLimits = defaultLimits(balance),
): OutcomeDecision {
  return (
    bossWinner(units, bossIds) ??
    gateWinner(units, siege) ??
    routWinner(units, balance, limits) ??
    (siege === undefined ? lateOutcome(units) : siegeHeld(units))
  );
}

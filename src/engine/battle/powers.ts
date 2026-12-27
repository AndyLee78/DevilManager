import { record } from "./events";
import type {
  Balance,
  BattleEvent,
  BattleSession,
  BattleUnit,
  PowerError,
  PowerFailure,
  PowerId,
  PowerOrder,
  PowerTarget,
  RoundPowers,
  Side,
} from "./types";

/**
 * 권능(기획서 5.2, 데이터 명세 5.5). 교체 뒤, 라운드의 첫 단계 앞에 듣는다. 난수를 쓰지 않는다.
 * 거절된 지시는 까닭만 남기고 횟수를 쓰지 않는다.
 */
export function applyPowers(
  session: BattleSession,
  orders: readonly PowerOrder[] | undefined,
  nextRound: number,
  events: BattleEvent[] | undefined,
): { failures: PowerFailure[]; active: RoundPowers } {
  const failures: PowerFailure[] = [];
  const active: RoundPowers = { veiledLanes: { a: [], b: [] } };
  for (const order of orders ?? []) {
    const reason = applyOne(session, order, nextRound, active, events);
    if (reason !== undefined) failures.push({ order, reason });
  }
  return { failures, active };
}

/** 이 진영이 앞으로 쓸 수 있는 권능의 수. */
export function powerUsesLeft(session: BattleSession, side: Side): number {
  const used = session.powersUsed.filter((p) => p.side === side).length;
  return Math.max(0, (session.input[side].powers?.uses ?? 0) - used);
}

/** 지금 이 지시를 내리면 거절될 까닭. 들을 수 있으면 undefined. 세션을 바꾸지 않는다. */
export function powerError(session: BattleSession, order: PowerOrder): PowerError | undefined {
  const { side, power } = order;
  if (session.input[side].powers?.loaded.includes(power) !== true) return "notLoaded";
  if (session.powersUsed.some((p) => p.side === side && p.power === power)) return "alreadyUsed";
  if (powerUsesLeft(session, side) === 0) return "noUsesLeft";
  const needsLane = power === "dreadCry" || power === "shadowVeil";
  const needsUnit = power === "bloodPact";
  if ((order.lane !== undefined) !== needsLane || (order.unitId !== undefined) !== needsUnit) {
    return "invalidTarget";
  }
  if (order.lane !== undefined) {
    const { lanes } = session.balance.grid;
    if (!Number.isInteger(order.lane) || order.lane < 1 || order.lane > lanes) {
      return "invalidTarget";
    }
  }
  if (needsLane) {
    return powerReach(session.units, order, session.balance).length === 0 ? "emptyLane" : undefined;
  }
  if (needsUnit) {
    const unit = session.units.find((u) => u.id === order.unitId && u.side === side);
    if (unit === undefined) return "unitMissing";
    if (!unit.alive) return "unitNotAlive";
    return unit.hp >= unit.maxHp ? "unitUnhurt" : undefined;
  }
  return undefined;
}

/** 권능이 닿는지 보는 데 필요한 부대의 값. 화면의 스냅숏으로도 물을 수 있다(T122). */
type PowerUnit = Pick<BattleUnit, "id" | "side" | "cell" | "alive" | "hp" | "maxHp" | "morale">;

/** 권능이 닿는 부대. 장막은 사격이 약해질 적 후열이다. */
export function powerReach<U extends PowerUnit>(
  units: readonly U[],
  { side, power, lane, unitId }: PowerOrder,
  balance: Balance,
): U[] {
  const enemies = (lanes: readonly number[]) =>
    units.filter((u) => u.alive && u.side !== side && lanes.includes(Number(u.cell.slice(1))));
  switch (power) {
    case "dreadCry":
      return lane === undefined ? [] : enemies([lane]);
    case "shadowVeil":
      return lane === undefined
        ? []
        : enemies(veilLanes(lane, balance)).filter((u) => u.cell[0] === "B");
    case "bloodPact":
      return units.filter((u) => u.alive && u.side === side && u.id === unitId);
    case "dominion":
      return units.filter((u) => u.alive && u.side === side);
  }
}

/** 권능이 닿은 부대의 체력과 사기. 사기는 0 아래로도 내려간다. */
export function powerAfter(
  unit: Pick<BattleUnit, "hp" | "maxHp" | "morale">,
  power: PowerId,
  { powers: k }: Balance,
): { hp: number; morale: number } {
  const { hp, maxHp, morale } = unit;
  switch (power) {
    case "dreadCry":
      return { hp, morale: morale - k.dreadCry.morale };
    case "bloodPact":
      return { hp: Math.min(maxHp, hp + maxHp * k.bloodPact.hpRatio), morale };
    case "shadowVeil":
      return { hp, morale };
    case "dominion":
      return { hp, morale: morale + k.dominion.morale };
  }
}

function applyOne(
  session: BattleSession,
  order: PowerOrder,
  round: number,
  active: RoundPowers,
  events: BattleEvent[] | undefined,
): PowerError | undefined {
  const reason = powerError(session, order);
  if (reason !== undefined) return reason;
  const { side, power } = order;
  let changed: BattleUnit[] = [];
  let lanes: number[] = [];
  if (power === "shadowVeil") {
    lanes = veilLanes(order.lane!, session.balance);
    active.veiledLanes[side === "a" ? "b" : "a"] = lanes;
  } else {
    if (order.lane !== undefined) lanes = [order.lane];
    changed = powerReach(session.units, order, session.balance);
    // 사기가 0 이하가 되어도 여기서 빼지 않는다. 이 라운드의 사기 단계가 이탈로 만든다.
    for (const u of changed) Object.assign(u, powerAfter(u, power, session.balance));
  }
  session.powersUsed.push({
    side,
    power,
    round,
    ...(order.lane === undefined ? {} : { lane: order.lane }),
    ...(order.unitId === undefined ? {} : { unitId: order.unitId }),
  });
  const targets: PowerTarget[] = changed.map((u) => ({ unit: u.id, hp: u.hp, morale: u.morale }));
  record(events, { t: "power", round, side, power, lanes, targets });
  return undefined;
}

/** 고른 레인과 인접 레인. */
export function veilLanes(lane: number, balance: Balance): number[] {
  return [lane - 1, lane, lane + 1].filter((l) => l >= 1 && l <= balance.grid.lanes);
}

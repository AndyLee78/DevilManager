import { record } from "./events";
import type {
  Balance,
  BattleEvent,
  BattleSession,
  BattleUnit,
  PowerError,
  PowerFailure,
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
  switch (power) {
    case "dreadCry":
      return enemiesIn(session, side, [order.lane!]).length === 0 ? "emptyLane" : undefined;
    case "shadowVeil":
      return enemiesIn(session, side, veilLanes(order.lane!, session.balance)).some(
        (u) => u.cell[0] === "B",
      )
        ? undefined
        : "emptyLane";
    case "bloodPact": {
      const unit = session.units.find((u) => u.id === order.unitId && u.side === side);
      if (unit === undefined) return "unitMissing";
      if (!unit.alive) return "unitNotAlive";
      return unit.hp >= unit.maxHp ? "unitUnhurt" : undefined;
    }
    case "dominion":
      return undefined;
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
  const k = session.balance.powers;
  let changed: BattleUnit[] = [];
  let lanes: number[] = [];
  switch (power) {
    case "dreadCry":
      lanes = [order.lane!];
      changed = enemiesIn(session, side, lanes);
      // 0 이하가 되어도 여기서 빼지 않는다. 이 라운드의 사기 단계가 이탈로 만든다.
      for (const u of changed) u.morale -= k.dreadCry.morale;
      break;
    case "bloodPact":
      changed = session.units.filter((u) => u.id === order.unitId && u.side === side);
      for (const u of changed) u.hp = Math.min(u.maxHp, u.hp + u.maxHp * k.bloodPact.hpRatio);
      break;
    case "shadowVeil":
      lanes = veilLanes(order.lane!, session.balance);
      active.veiledLanes[side === "a" ? "b" : "a"] = lanes;
      break;
    case "dominion":
      changed = session.units.filter((u) => u.alive && u.side === side);
      for (const u of changed) u.morale += k.dominion.morale;
      break;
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

function enemiesIn(session: BattleSession, side: Side, lanes: readonly number[]): BattleUnit[] {
  return session.units.filter(
    (u) => u.alive && u.side !== side && lanes.includes(Number(u.cell.slice(1))),
  );
}

/** 고른 레인과 인접 레인. */
function veilLanes(lane: number, balance: Balance): number[] {
  return [lane - 1, lane, lane + 1].filter((l) => l >= 1 && l <= balance.grid.lanes);
}

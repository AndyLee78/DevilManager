import { record } from "./events";
import type {
  Balance,
  BattleEvent,
  BattleInput,
  BattleSession,
  BattleUnit,
  CellId,
  PowerError,
  PowerFailure,
  PowerId,
  PowerOrder,
  PowerTarget,
  PowerUse,
  RoundPowers,
  Row,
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
  const active: RoundPowers = {
    shadowVeil: { a: [], b: [] },
    fireRain: { a: [], b: [] },
    ironWall: { a: [], b: [] },
    gale: { a: [], b: [] },
    arcana: { a: arcanaLanes(session.units, "a"), b: arcanaLanes(session.units, "b") },
  };
  for (const order of orders ?? []) {
    const reason = applyOne(session, order, nextRound, active, events);
    if (reason !== undefined) failures.push({ order, reason });
  }
  return { failures, active };
}

/**
 * 「기만」: 입력에 실은 칸의 결투를 겨루지 않게 한다. 적의 배치를 잘못 알아 그 칸에서 결투가 나지 않으면
 * 거절하고 횟수를 쓰지 않는다. 두 진영이 같은 칸을 고르면 a의 것만 듣는다.
 */
export function planDeceptions(
  input: BattleInput,
  units: readonly BattleUnit[],
): { cells: Map<CellId, Side>; used: PowerUse[]; failures: PowerFailure[] } {
  const cells = new Map<CellId, Side>();
  const used: PowerUse[] = [];
  const failures: PowerFailure[] = [];
  for (const side of ["a", "b"] as const) {
    const powers = input[side].powers;
    const cell = powers?.deceive;
    if (powers === undefined || cell === undefined) continue;
    const order: PowerOrder = { side, power: "deception", cell };
    const reason: PowerError | undefined = !powers.loaded.includes("deception")
      ? "notLoaded"
      : powers.uses < 1
        ? "noUsesLeft"
        : units.filter((u) => u.cell === cell).length < 2 || cells.has(cell)
          ? "noDuel"
          : undefined;
    if (reason !== undefined) {
      failures.push({ order, reason });
      continue;
    }
    cells.set(cell, side);
    used.push({ ...order, round: 0 });
  }
  return { cells, used, failures };
}

/** 레인을 고르는 권능. */
export function needsLane(power: PowerId): boolean {
  return power !== "bloodPact" && power !== "dominion" && power !== "deception";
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
  if (power === "deception") return "onlyBefore";
  const byLane = needsLane(power);
  const needsUnit = power === "bloodPact";
  if (
    (order.lane !== undefined) !== byLane ||
    (order.unitId !== undefined) !== needsUnit ||
    order.cell !== undefined
  ) {
    return "invalidTarget";
  }
  if (order.lane !== undefined) {
    const { lanes } = session.balance.grid;
    if (!Number.isInteger(order.lane) || order.lane < 1 || order.lane > lanes) {
      return "invalidTarget";
    }
  }
  if (power === "gale" && !isFlank(order.lane!, session.balance)) return "invalidTarget";
  if (byLane) {
    if (powerReach(session.units, order, session.balance).length > 0) return undefined;
    return power === "dreadCry" || power === "shadowVeil" ? "emptyLane" : "noAlly";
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

/** 권능이 닿는 부대. 장막은 사격이 약해질 적 후열, 출신 권능은 힘을 받을 아군 전열이나 후열이다. */
export function powerReach<U extends PowerUnit>(
  units: readonly U[],
  { side, power, lane, unitId }: PowerOrder,
  balance: Balance,
): U[] {
  const enemies = (lanes: readonly number[]) =>
    units.filter((u) => u.alive && u.side !== side && lanes.includes(Number(u.cell.slice(1))));
  const allies = (row: Row) =>
    units.filter(
      (u) => u.alive && u.side === side && u.cell[0] === row && Number(u.cell.slice(1)) === lane,
    );
  switch (power) {
    case "fireRain":
      return allies("B");
    case "ironWall":
      return allies("F");
    case "gale":
      return lane !== undefined && isFlank(lane, balance) ? allies("F") : [];
    case "deception":
      return [];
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

/** 깨어난 비술 장군(5.6)이 서 있는 레인. 여럿이 한 레인에 서도 한 번만 듣는다. */
export function arcanaLanes(
  units: readonly Pick<BattleUnit, "side" | "cell" | "alive" | "bloodTrait">[],
  side: Side,
): number[] {
  return units
    .filter((u) => u.alive && u.side === side && u.bloodTrait === "arcana")
    .map((u) => Number(u.cell.slice(1)));
}

/** 이 칸에 듣는 권능의 세기: 비술이 선 레인(arcanaLanes)이면 커지고, 아니면 1이다. */
export function powerStrength(arcana: readonly number[], cell: CellId, balance: Balance): number {
  return arcana.includes(Number(cell.slice(1))) ? balance.bloodTraits.arcana.powerMult : 1;
}

/** 배율로 듣는 권능(장막, 불비, 철벽, 질풍)을 세기만큼 키운다: 1에서 벌어진 만큼에 곱한다. */
export function strengthened(mult: number, strength: number): number {
  return Math.max(0, 1 + (mult - 1) * strength);
}

/** 권능이 닿은 부대의 체력과 사기. 사기는 0 아래로도 내려간다. strength는 비술(5.6)이 키운 몫이다. */
export function powerAfter(
  unit: Pick<BattleUnit, "hp" | "maxHp" | "morale">,
  power: PowerId,
  { powers: k }: Balance,
  strength = 1,
): { hp: number; morale: number } {
  const { hp, maxHp, morale } = unit;
  switch (power) {
    case "dreadCry":
      return { hp, morale: morale - k.dreadCry.morale * strength };
    case "bloodPact":
      return { hp: Math.min(maxHp, hp + maxHp * k.bloodPact.hpRatio * strength), morale };
    case "shadowVeil":
    case "fireRain":
    case "ironWall":
    case "gale":
    case "deception":
      return { hp, morale };
    case "dominion":
      return { hp, morale: morale + k.dominion.morale * strength };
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
    active.shadowVeil[side === "a" ? "b" : "a"] = lanes;
  } else if (power === "fireRain" || power === "ironWall" || power === "gale") {
    lanes = [order.lane!];
    active[power][side] = lanes;
  } else {
    if (order.lane !== undefined) lanes = [order.lane];
    changed = powerReach(session.units, order, session.balance);
    // 사기가 0 이하가 되어도 여기서 빼지 않는다. 이 라운드의 사기 단계가 이탈로 만든다.
    for (const u of changed) {
      const strength = powerStrength(active.arcana[side], u.cell, session.balance);
      Object.assign(u, powerAfter(u, power, session.balance, strength));
    }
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

/** 측면 레인. 「질풍」은 여기에만 듣는다. */
function isFlank(lane: number, { grid }: Balance): boolean {
  return (grid.hybridLanes as readonly number[]).includes(lane);
}

/** 고른 레인과 인접 레인. */
export function veilLanes(lane: number, balance: Balance): number[] {
  return [lane - 1, lane, lane + 1].filter((l) => l >= 1 && l <= balance.grid.lanes);
}

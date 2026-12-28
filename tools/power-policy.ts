import type { Content } from "@content/schema";
import { buildArmy } from "@engine/battle/build";
import { expectedDuel } from "@engine/battle/duel";
import { finishBattle, isFinished, startBattle, stepRound } from "@engine/battle/simulate";
import { needsLane, powerError, powerReach, powerUsesLeft } from "@engine/battle/powers";
import { routLimits } from "@engine/battle/outcome";
import { createRng } from "@engine/rng";
import type {
  BattleInput,
  BattleSession,
  BattleUnit,
  CellId,
  PowerId,
  PowerOrder,
  Side,
} from "@engine/battle/types";

/**
 * 권능을 쓰는 방법(T123 측정). 측정 도구만 쓴다. 게임의 자동 진행과 참모는 권능을 쓰지 않는다.
 *
 * - first: 첫 라운드에 모두 쓴다. 적이 가장 많은 레인, 가장 다친 부대를 고른다.
 * - timed: 전장에 보이는 체력과 사기 막대만 보고 때를 고른다. 사기 막대는 50 아래에서만 보인다(T98).
 * - aimed: 첫 라운드에 모두 쓰되, 어디에 쓸지는 끝까지 싸워 보고 고른다. ahead와 견주면 때를 고른 값이 남는다.
 * - second: aimed와 같되 일부러 두 번째 라운드에 쓴다.
 * - ahead: 라운드마다 「지금 쓰기」와 「다음 라운드에 쓰기」를 끝까지 싸워 보고 고른다. 적의 능력을 다 아는
 *   셈이라 사람이 낼 수 있는 위쪽 끝이다. 싸워 보는 난수는 실제 전투와 다르다.
 *   미루는 쪽은 다음 라운드에 first처럼 쓴 것으로 친다. 그래서 지금 쓰는 쪽으로 조금 치우친다.
 * - patient: ahead와 같되 미루는 쪽도 다음 라운드에 싸워 보고 곳을 고른다. 때의 값을 치우침 없이 잰다. 느리다.
 */
export const POWER_USES = ["first", "timed", "aimed", "second", "ahead", "patient"] as const;
export type PowerUseStyle = (typeof POWER_USES)[number];

/** 사기 막대가 보이기 시작하는 값. */
const SHOWN_MORALE = 50;
/** 한 라운드를 더 싸우면 대개 잃는 사기. 이보다 낮으면 권능이 없어도 그 라운드에 무너질 만하다. */
const ROUND_LOSS = 15;
/** ahead가 선택지마다 끝까지 싸워 보는 수. */
const AHEAD_SIMS = 10;
/** 다친 아군으로 치는 체력 비율. 30% 회복이 버려지지 않는다. */
const HURT = 0.55;
/** 패주까지 이만큼 남으면 아끼지 않는다. */
const LAST_CHANCE = 2;

function lanesOf(session: BattleSession): number[] {
  return Array.from({ length: session.balance.grid.lanes }, (_, i) => i + 1);
}

function shownMorale(u: BattleUnit): number {
  return u.morale <= SHOWN_MORALE ? u.morale : Infinity;
}

/** 점수가 가장 큰 것. 같으면 가운데 레인에 가까운 것. */
function bestLane(session: BattleSession, score: (lane: number) => number): number {
  const middle = (session.balance.grid.lanes + 1) / 2;
  return lanesOf(session).sort(
    (a, b) => score(b) - score(a) || Math.abs(a - middle) - Math.abs(b - middle) || a - b,
  )[0]!;
}

/** 이 권능을 지금 쓴다면 어디에. timed는 아직 때가 아니면 undefined. */
function aim(
  session: BattleSession,
  side: Side,
  power: PowerId,
  style: PowerUseStyle,
): PowerOrder | undefined {
  const mine = session.units.filter((u) => u.alive && u.side === side);
  const foes = session.units.filter((u) => u.alive && u.side !== side);
  const reach = (lane: number) => powerReach(session.units, { side, power, lane }, session.balance);
  const limits = routLimits(session.input, session.balance);
  const enemy: Side = side === "a" ? "b" : "a";
  // 어느 쪽이든 곧 끝날 것 같으면 남기지 않는다.
  const last =
    style === "first" ||
    mine.length - limits[side] <= LAST_CHANCE ||
    foes.length - limits[enemy] <= LAST_CHANCE ||
    session.round >= session.balance.outcome.maxRounds - 1;
  switch (power) {
    case "dreadCry": {
      if (style === "first")
        return { side, power, lane: bestLane(session, (l) => reach(l).length) };
      const fall = session.balance.powers.dreadCry.morale + ROUND_LOSS;
      // 그냥 두어도 무너질 적에게는 쓰지 않는다.
      const broken = (l: number) =>
        reach(l).filter((u) => shownMorale(u) > ROUND_LOSS && shownMorale(u) <= fall).length;
      const lane = bestLane(session, (l) => broken(l) * 10 + reach(l).length);
      return broken(lane) > 0 || last ? { side, power, lane } : undefined;
    }
    case "deception":
      // 결투 전에만 듣는다. deceiveCell이 고른다.
      return undefined;
    case "fireRain":
    case "ironWall":
    case "gale":
      // 레인마다 한 부대뿐이라 간단한 규칙으로는 가운데에 가까운 곳이다.
      return { side, power, lane: bestLane(session, (l) => reach(l).length) };
    case "shadowVeil":
      // 적 후열은 처음에 가장 많다. 미룰 까닭이 없어 두 방법이 같다.
      return { side, power, lane: bestLane(session, (l) => reach(l).length) };
    case "bloodPact": {
      const ratio = (u: BattleUnit) => u.hp / u.maxHp;
      const [unit] = [...mine].sort((a, b) => ratio(a) - ratio(b) || a.id.localeCompare(b.id));
      if (unit === undefined || (!last && ratio(unit) > HURT)) return undefined;
      return { side, power, unitId: unit.id };
    }
    case "dominion": {
      const saved = (u: BattleUnit) =>
        shownMorale(u) <= ROUND_LOSS &&
        shownMorale(u) + session.balance.powers.dominion.morale > ROUND_LOSS;
      return last || mine.some(saved) ? { side, power } : undefined;
    }
  }
}

/** 싸워 볼 사본. 부대와 바뀌는 칸만 새로 만들고 내용 데이터는 함께 쓴다. */
function copy(session: BattleSession, sim: number): BattleSession {
  return {
    ...session,
    units: session.units.map((u) => ({ ...u })),
    reserves: { a: [...session.reserves.a], b: [...session.reserves.b] },
    subsUsed: { ...session.subsUsed },
    powersUsed: [...session.powersUsed],
    fallenGenerals: [...session.fallenGenerals],
    events: [],
    ...(session.siege === undefined ? {} : { siege: { ...session.siege } }),
    rngState: createRng(session.round * 1000 + sim).getState(),
  };
}

/** 이 권능을 쓸 수 있는 모든 곳. */
function everywhere(session: BattleSession, side: Side, power: PowerId): PowerOrder[] {
  const all: PowerOrder[] = needsLane(power)
    ? lanesOf(session).map((lane) => ({ side, power, lane }))
    : power === "bloodPact"
      ? session.units.filter((u) => u.side === side).map((u) => ({ side, power, unitId: u.id }))
      : [{ side, power }];
  return all.filter((o) => powerError(session, o) === undefined);
}

/** 권능마다 가장 나은 곳에 지금 쓰는 것과 한 라운드 미루는 것을 견준다. */
function aheadOrders(
  session: BattleSession,
  side: Side,
  style: "aimed" | "ahead" | "patient",
): PowerOrder[] {
  const wait = style !== "aimed";
  const chosen: PowerOrder[] = [];
  const wins = (now: PowerOrder[]): number => {
    let w = 0;
    for (let i = 0; i < AHEAD_SIMS; i += 1) {
      const s = copy(session, i);
      stepRound(s, { powers: now });
      // 미룬 권능은 다음 라운드에 쓴 것으로 친다.
      if (style === "patient" && !isFinished(s) && powerUsesLeft(s, side) > 0) {
        stepRound(s, { powers: aheadOrders(s, side, "aimed") });
      }
      while (!isFinished(s)) stepRound(s, { powers: powerOrders(s, side, "first") });
      if (finishBattle(s).winner === side) w += 1;
    }
    return w;
  };
  let left = powerUsesLeft(session, side);
  let best = wait ? wins(chosen) : -1;
  for (const power of session.input[side].powers?.loaded ?? []) {
    if (left === 0) break;
    let pick: PowerOrder | undefined;
    if (!wait) best = -1;
    for (const order of everywhere(session, side, power)) {
      const w = wins([...chosen, order]);
      // 비기면 아끼지 않는다. 미뤄서 얻는 것이 없다.
      if (w > best || (w === best && pick === undefined)) {
        best = w;
        pick = order;
      }
    }
    if (pick === undefined) continue;
    chosen.push(pick);
    left -= 1;
  }
  return chosen;
}

/** 다음 라운드에 내릴 권능 지시. 거절될 지시는 내지 않는다. */
export function powerOrders(
  session: BattleSession,
  side: Side,
  style: PowerUseStyle,
): PowerOrder[] {
  if (style !== "first" && style !== "timed") {
    if (powerUsesLeft(session, side) === 0) return [];
    if (style === "ahead" || style === "patient") return aheadOrders(session, side, style);
    return session.round === (style === "aimed" ? 0 : 1) ? aheadOrders(session, side, "aimed") : [];
  }
  const out: PowerOrder[] = [];
  let left = powerUsesLeft(session, side);
  for (const power of session.input[side].powers?.loaded ?? []) {
    if (left === 0) break;
    const order = aim(session, side, power, style);
    if (order === undefined || powerError(session, order) !== undefined) continue;
    out.push(order);
    left -= 1;
  }
  return out;
}

/**
 * 「기만」(T126)을 쓸 칸. 결투 전에 고르므로 전투마다가 아니라 맞수마다 한 번 정한다.
 * first는 질 것 같은 첫 결투(없으면 쓰지 않는다), 나머지는 칸마다 sims번 싸워 보고 가장 많이 이긴 칸이다.
 */
export function deceiveCell(
  input: BattleInput,
  side: Side,
  style: PowerUseStyle,
  sims: number,
  content: Content,
): CellId | undefined {
  const foes = new Map(buildArmy(input.b, "b", content).map((u) => [u.cell, u]));
  const pairs = buildArmy(input.a, "a", content).flatMap((a) => {
    const b = foes.get(a.cell);
    return b === undefined ? [] : [{ cell: a.cell, a, b }];
  });
  if (style === "first") {
    const lost = side === "a" ? "bWin" : "aWin";
    return pairs.find((p) => expectedDuel(p.a, p.b, content.balance).result === lost)?.cell;
  }
  const wins = (cell: CellId | undefined): number => {
    const tried = cell === undefined ? input : withDeceive(input, side, cell);
    let w = 0;
    for (let i = 0; i < sims; i += 1) {
      const s = startBattle(tried, content, createRng(7000 + i));
      fightOut(s, side);
      if (finishBattle(s).winner === side) w += 1;
    }
    return w;
  };
  let best = wins(undefined);
  let pick: CellId | undefined;
  for (const { cell } of pairs) {
    const w = wins(cell);
    if (w > best) [best, pick] = [w, cell];
  }
  return pick;
}

export function withDeceive(input: BattleInput, side: Side, cell: CellId): BattleInput {
  const army = input[side];
  const { loaded, uses } = army.powers!;
  return { ...input, [side]: { ...army, powers: { loaded, uses, deceive: cell } } };
}

/** 끝까지 싸운다. style이 없으면 권능을 쓰지 않는다. */
export function fightOut(session: BattleSession, side: Side, style?: PowerUseStyle): void {
  while (!isFinished(session)) {
    stepRound(session, style === undefined ? {} : { powers: powerOrders(session, side, style) });
  }
}

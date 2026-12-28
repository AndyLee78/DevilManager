import type { Content } from "@content/schema";
import type { Rng } from "../rng";
import { createRng } from "../rng";
import { applyCondition, applySiegeThreat, buildArmy } from "./build";
import { resolveDuels } from "./duel";
import { record } from "./events";
import {
  bossWinner,
  gateWinner,
  lateOutcome,
  siegeHeld,
  routLimits,
  routWinner,
  shouldStopForEqualRout,
  type OutcomeDecision,
} from "./outcome";
import { applyPowers, planDeceptions } from "./powers";
import { moraleBroken, runRound } from "./round";
import { applySubstitutions } from "./substitution";
import type {
  BattleEvent,
  BattleInput,
  BattleResult,
  BattleSession,
  BattleUnit,
  RoundOrders,
  RoundState,
  Side,
  UnitInput,
} from "./types";

export function startBattle(input: BattleInput, content: Content, rng: Rng): BattleSession {
  const recordEvents = input.recordEvents !== false;
  const events: BattleEvent[] = [];
  const eventSink = recordEvents ? events : undefined;

  let units: BattleUnit[] = [
    ...buildArmy(input.a, "a", content),
    ...buildArmy(input.b, "b", content),
  ];
  for (const unit of units) applySiegeThreat(unit, input.siege);
  units = applyCondition(units, content.balance, rng);
  // 5.5: 「기만」만 결투 앞에 듣는다.
  const deceptions = planDeceptions(input, units);
  const duels = resolveDuels(units, content.balance, rng, eventSink, deceptions.cells);
  const unitSources: Record<string, UnitInput> = {};
  for (const unit of input.a.units) {
    unitSources[unit.id] = unit;
  }
  for (const unit of input.b.units) {
    unitSources[unit.id] = unit;
  }

  return {
    input,
    round: 0,
    units,
    reserves: {
      a: [...(input.a.reserves ?? [])],
      b: [...(input.b.reserves ?? [])],
    },
    subsUsed: { a: 0, b: 0 },
    rngState: rng.getState(),
    events,
    finished: false,
    balance: content.balance,
    content,
    unitSources,
    duels,
    fallenGenerals: [],
    lastSubstitutionFailures: [],
    powersUsed: deceptions.used,
    lastPowerFailures: deceptions.failures,
    ...(input.siege === undefined
      ? {}
      : {
          siege: {
            wall: input.siege.wall,
            gateDamageRatio: input.siege.gateDamageRatio,
            gateHp: input.siege.gateHp,
          },
        }),
  };
}

export function stepRound(session: BattleSession, orders: RoundOrders = {}): BattleSession {
  if (session.finished) {
    return session;
  }

  const rng = createRng(session.rngState);
  const recordEvents = session.input.recordEvents !== false;
  const eventSink = recordEvents ? session.events : undefined;
  const nextRound = session.round + 1;

  // 5.4: 교체는 라운드 단계보다 먼저. 사망 판정 스냅샷은 교체 뒤에 잡는다.
  session.lastSubstitutionFailures = applySubstitutions(
    session,
    orders.substitutions,
    session.content,
    nextRound,
    eventSink,
  );

  // 5.5: 권능은 교체 뒤, 첫 단계 앞.
  const powers = applyPowers(session, orders.powers, nextRound, eventSink);
  session.lastPowerFailures = powers.failures;

  const aliveGenerals = session.units.filter((unit) => unit.alive && unit.generalId !== undefined);

  const roundState: RoundState = {
    round: session.round,
    units: session.units,
    events: session.events,
    recordEvents,
    ...(session.siege === undefined ? {} : { siege: session.siege }),
    foreignCoverMult: {
      a: session.input.a.foreignCoverMult ?? 1,
      b: session.input.b.foreignCoverMult ?? 1,
    },
    powers: powers.active,
  };
  runRound(roundState, orders, session.balance, rng);
  session.round = roundState.round;

  rollFallenGenerals(session, aliveGenerals, rng);
  session.rngState = rng.getState();

  const decision = decideAfterRound(session);
  if (decision) {
    finalize(session, decision, eventSink);
  }
  return session;
}

export function isFinished(session: BattleSession): boolean {
  return session.finished;
}

export function finishBattle(session: BattleSession): BattleResult {
  if (session.result !== undefined) {
    return session.result;
  }
  const decision = lateDecision(session);
  const recordEvents = session.input.recordEvents !== false;
  finalize(session, decision, recordEvents ? session.events : undefined);
  if (session.result === undefined) {
    throw new Error("finishBattle failed to produce a result");
  }
  return session.result;
}

export function simulateBattle(input: BattleInput, content: Content, rng: Rng): BattleResult {
  const session = startBattle(input, content, rng);
  while (!isFinished(session)) {
    stepRound(session, {});
  }
  return finishBattle(session);
}

/**
 * 라운드 끝 승패 판정. 우두머리(8.2) → 성문(9.2) → 패주 → 동수 패주 → 마지막 라운드 순서다.
 */
export function decideAfterRound(session: BattleSession): OutcomeDecision | undefined {
  const boss = bossWinner(session.units, {
    a: session.input.a.bossUnitId,
    b: session.input.b.bossUnitId,
  });
  if (boss) {
    return boss;
  }
  const gate = gateWinner(session.units, session.siege);
  if (gate) {
    return gate;
  }
  const limits = routLimits(session.input, session.balance);
  const immediate = routWinner(session.units, session.balance, limits);
  if (immediate) {
    return immediate;
  }
  if (shouldStopForEqualRout(session.units, session.balance, limits)) {
    return lateDecision(session);
  }
  if (session.round >= session.balance.outcome.maxRounds) {
    return lateDecision(session);
  }
  return undefined;
}

/** 패주 없이 끝난 전투의 판정. 공성이면 수비 측이 지킨 것이다(9.2, Q-014). */
function lateDecision(session: BattleSession): OutcomeDecision {
  return session.siege === undefined ? lateOutcome(session.units) : siegeHeld(session.units);
}

function rollFallenGenerals(session: BattleSession, previouslyAlive: BattleUnit[], rng: Rng): void {
  for (const unit of previouslyAlive) {
    if (unit.alive || unit.generalId === undefined) {
      continue;
    }
    const diedRoll = rng.chance(session.balance.general.deathChance);
    session.fallenGenerals.push({
      generalId: unit.generalId,
      side: unit.side,
      diedRoll,
    });
  }
}

/** 이탈한 부대: 쓰러졌고 체력이 0 이하거나 사기가 이탈하는 선 이하. 교체로 나간 부대는 둘 다 남아 있어 빠진다. */
function outUnits(session: BattleSession): Record<Side, string[]> {
  const out: Record<Side, string[]> = { a: [], b: [] };
  for (const u of session.units) {
    if (!u.alive && (u.hp <= 0 || moraleBroken(u))) {
      out[u.side].push(u.id);
    }
  }
  return out;
}

function idsOf(
  session: BattleSession,
  keep: (unit: BattleUnit) => boolean,
): Record<Side, string[]> {
  const ids: Record<Side, string[]> = { a: [], b: [] };
  for (const u of session.units) if (keep(u)) ids[u.side].push(u.id);
  return ids;
}

function finalize(
  session: BattleSession,
  decision: OutcomeDecision,
  events: BattleEvent[] | undefined,
): void {
  session.finished = true;
  record(events, {
    t: "end",
    round: session.round,
    winner: decision.winner,
    reason: decision.reason,
  });
  session.result = {
    winner: decision.winner,
    endRound: session.round,
    reason: decision.reason,
    duels: session.duels,
    survivors: decision.survivors,
    outUnits: outUnits(session),
    fielded: idsOf(session, () => true),
    stood: idsOf(session, (u) => u.alive),
    fallenGenerals: session.fallenGenerals,
    ...(session.powersUsed.length === 0 ? {} : { powersUsed: session.powersUsed }),
    events: session.input.recordEvents === false ? [] : session.events,
  };
}

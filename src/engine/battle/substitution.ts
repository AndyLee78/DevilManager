import type { Content } from "@content/schema";
import {
  applySiegeThreat,
  buildUnit,
  generalLeadValue,
  leadBonusFromPeers,
  type LeadPeer,
} from "./build";
import { record } from "./events";
import type {
  BattleEvent,
  BattleSession,
  BattleUnit,
  CellId,
  Side,
  Substitution,
  SubstitutionFailure,
  UnitInput,
} from "./types";

export type { SubstitutionError, SubstitutionFailure } from "./types";

export function applySubstitutions(
  session: BattleSession,
  substitutions: readonly Substitution[] | undefined,
  content: Content,
  nextRound: number,
  events: BattleEvent[] | undefined,
): SubstitutionFailure[] {
  if (substitutions === undefined || substitutions.length === 0) {
    return [];
  }

  const failures: SubstitutionFailure[] = [];
  for (const substitution of substitutions) {
    const failure = applyOne(session, substitution, content, nextRound, events);
    if (failure !== undefined) {
      failures.push(failure);
    }
  }
  return failures;
}

function applyOne(
  session: BattleSession,
  substitution: Substitution,
  content: Content,
  nextRound: number,
  events: BattleEvent[] | undefined,
): SubstitutionFailure | undefined {
  const side = substitution.side;
  const maxSubs = session.balance.substitution.maxSubs;
  if (session.subsUsed[side] >= maxSubs) {
    return { substitution, reason: "maxSubsExceeded" };
  }

  const hasOut = substitution.outUnitId !== undefined;
  const hasEmpty = substitution.emptyCell !== undefined;
  if (hasOut === hasEmpty) {
    return { substitution, reason: "invalidTarget" };
  }

  const reserveIndex = session.reserves[side].findIndex(
    (unit) => unit.id === substitution.inReserveId,
  );
  if (reserveIndex < 0) {
    return { substitution, reason: "reserveMissing" };
  }

  let cell: CellId;
  let outUnit: BattleUnit | undefined;
  if (hasOut) {
    outUnit = session.units.find(
      (unit) => unit.id === substitution.outUnitId && unit.side === side,
    );
    if (outUnit === undefined) {
      return { substitution, reason: "outUnitMissing" };
    }
    if (!outUnit.alive) {
      return { substitution, reason: "outUnitNotAlive" };
    }
    cell = outUnit.cell;
  } else {
    const emptyCell = substitution.emptyCell;
    if (emptyCell === undefined) {
      return { substitution, reason: "emptyCellMissing" };
    }
    const occupied = session.units.some(
      (unit) => unit.side === side && unit.alive && unit.cell === emptyCell,
    );
    if (occupied) {
      return { substitution, reason: "emptyCellOccupied" };
    }
    cell = emptyCell;
  }

  const reserve = session.reserves[side][reserveIndex];
  if (reserve === undefined) {
    return { substitution, reason: "reserveMissing" };
  }

  if (outUnit !== undefined) {
    outUnit.alive = false;
  }

  const placed: UnitInput = { ...reserve, cell };
  const peers = leadPeersForSide(session, side, placed);
  const leadBonus = leadBonusFromPeers(Number(cell.slice(1)), peers, session.balance.general.leadK);
  const incoming = buildUnit(placed, side, content, leadBonus, nextRound);
  applySiegeThreat(incoming, session.input.siege);
  session.units.push(incoming);
  session.unitSources[incoming.id] = placed;
  session.reserves[side].splice(reserveIndex, 1);
  session.subsUsed[side] += 1;

  record(events, {
    t: "sub",
    round: nextRound,
    side,
    ...(outUnit === undefined ? {} : { outUnit: outUnit.id }),
    inUnit: incoming.id,
    cell,
    hp: incoming.hp,
    maxHp: incoming.maxHp,
    morale: incoming.morale,
  });
  return undefined;
}

function leadPeersForSide(session: BattleSession, side: Side, incoming: UnitInput): LeadPeer[] {
  const peers: LeadPeer[] = [
    {
      lane: Number(incoming.cell.slice(1)),
      lead: generalLeadValue(incoming.general),
    },
  ];
  for (const unit of session.units) {
    if (!unit.alive || unit.side !== side) {
      continue;
    }
    const source = session.unitSources[unit.id];
    peers.push({
      lane: Number(unit.cell.slice(1)),
      lead: generalLeadValue(source?.general),
    });
  }
  return peers;
}

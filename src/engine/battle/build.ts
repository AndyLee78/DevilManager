import type { Content } from "@content/schema";
import type { Rng } from "../rng";
import type {
  ArmyInput,
  BattleUnit,
  CellId,
  GeneralInput,
  Row,
  Side,
  StatBlock,
  StatId,
  TroopId,
  UnitInput,
  SiegeOptions,
} from "./types";

const STATS: readonly StatId[] = ["hp", "def", "thr", "atk", "crit", "mind", "spd", "sup"];
const ROWS: readonly Row[] = ["F", "M", "B"];
/** 장군 자연 열의 주 능력은 이 병종의 주 능력이다(데이터 명세 9.1). */
export const ROW_TROOP: Record<Row, TroopId> = { F: "shield", M: "priest", B: "archer" };
const STEP_NAME = ["unnatural", "awkward", "proficient", "natural"] as const;

type TroopNatural = Row | "flank";

export function aptStep(
  natural: TroopNatural,
  row: Row,
  lane: number,
  hybridLanes: readonly number[],
): number {
  if (natural === "flank") {
    if (row === "M") {
      return 0;
    }
    return hybridLanes.includes(lane) ? 3 : 1;
  }
  const distance = Math.abs(ROWS.indexOf(row) - ROWS.indexOf(natural));
  if (distance === 0) {
    return 3;
  }
  if (distance === 1) {
    return 1;
  }
  return 0;
}

export interface LeadPeer {
  lane: number;
  lead?: number;
}

export function generalLeadValue(general: GeneralInput | undefined): number | undefined {
  if (general === undefined || general.adapting === true) {
    return undefined;
  }
  return general.lead ?? general.ability;
}

export function leadBonusFromPeers(
  lane: number,
  peers: readonly LeadPeer[],
  leadK: number,
): number {
  const leads = peers.flatMap((peer) =>
    peer.lead !== undefined && Math.abs(peer.lane - lane) <= 1 ? [peer.lead] : [],
  );
  return leads.length > 0 ? Math.max(...leads) * leadK : 0;
}

export function buildUnit(
  unit: UnitInput,
  side: Side,
  content: Content,
  leadBonus: number,
  enteredRound?: number,
): BattleUnit {
  const balance = content.balance;
  const hybridLanes = balance.grid.hybridLanes;
  const row = rowOf(unit.cell);
  const lane = laneOf(unit.cell);
  const troop = troopDef(content, unit.troop);
  const natural = troop.natural;
  let step = aptStep(natural, row, lane, hybridLanes);
  const general = unit.general;
  const gRow = general === undefined ? undefined : generalRow(general, natural, row);
  if (general !== undefined && gRow !== undefined) {
    const generalStep = aptStep(gRow, row, lane, hybridLanes);
    if (generalStep > step) {
      step = step === 0 ? 1 : Math.min(step + 1, 3);
    }
  }
  const aptitude = aptitudeValue(content, step);
  const coh = balance.cohesion.base + unit.cohesion / balance.cohesion.divisor + leadBonus;
  const generalMains =
    gRow === undefined ? undefined : new Set(troopDef(content, ROW_TROOP[gRow]).mainStats);
  const mains = new Set(troop.mainStats);
  const eff = blankStats();
  const duelEff = blankStats();
  for (const stat of STATS) {
    // 데이터 명세 8.1: stats에 값이 있으면 그 값을 그대로 쓴다(주 능력·0.6배 구분 없음).
    // 값이 빠진 능력은 1단계 규칙(ability, 주 능력이 아니면 × offStatMult)으로 채운다. Q-003
    const unitBase =
      unit.stats?.[stat] ??
      (mains.has(stat) ? unit.ability : unit.ability * balance.unit.offStatMult);
    // 데이터 명세 9.1: 장군 stats에 값이 있으면 그대로 쓴다. 빠진 능력은 부대와 같이 1단계 규칙. Q-003
    const gStat =
      general === undefined || generalMains === undefined
        ? 0
        : (general.stats?.[stat] ??
          (generalMains.has(stat) ? general.ability : general.ability * balance.unit.offStatMult));
    const base =
      general === undefined
        ? unitBase
        : unitBase * balance.general.unitWeight + gStat * balance.general.generalWeight;
    eff[stat] = base * aptitude * coh;
    if (general !== undefined && gRow !== undefined) {
      const generalAptitude = aptitudeValue(content, aptStep(gRow, row, lane, hybridLanes));
      duelEff[stat] = gStat * generalAptitude * coh;
    }
  }
  const maxHp = eff.hp * balance.unit.hpPerVit * (unit.hpMult ?? 1);
  return {
    id: unit.id,
    side,
    troop: unit.troop,
    cell: unit.cell,
    cohesion: unit.cohesion,
    eff,
    duelEff: general === undefined ? { ...eff } : duelEff,
    maxHp,
    hp: maxHp,
    morale:
      balance.unit.moraleBase +
      unit.cohesion * balance.unit.moralePerCohesion +
      (unit.rankBonus ?? 0),
    alive: true,
    initiative: false,
    stunned: false,
    leadBonus,
    ...(general === undefined ? {} : { generalId: general.id }),
    ...(general?.bloodTrait === undefined ? {} : { bloodTrait: general.bloodTrait }),
    ...(enteredRound === undefined ? {} : { enteredRound }),
    ...(unit.origin === undefined ? {} : { origin: unit.origin }),
    ...(unit.duelDamageMult === undefined ? {} : { duelDamageMult: unit.duelDamageMult }),
    ...(unit.breakMorale === undefined ? {} : { breakMorale: unit.breakMorale }),
    ...(unit.damageMult === undefined ? {} : { damageMult: unit.damageMult }),
  };
}

/** 표시용 「능력」: 병종 주 능력 3개의 평균(데이터 명세 8.1). stats가 없으면 ability 그대로다. */
export function displayAbility(
  unit: Pick<UnitInput, "troop" | "ability" | "stats">,
  content: Content,
): number {
  const mains = troopDef(content, unit.troop).mainStats;
  const sum = mains.reduce((acc, stat) => acc + (unit.stats?.[stat] ?? unit.ability), 0);
  return sum / mains.length;
}

export function buildArmy(army: ArmyInput, side: Side, content: Content): BattleUnit[] {
  const placed = army.units.map((unit) => {
    const lane = laneOf(unit.cell);
    return { unit, lane, lead: generalLeadValue(unit.general) };
  });

  return placed.map(({ unit, lane }) => {
    const leadBonus = leadBonusFromPeers(lane, placed, content.balance.general.leadK);
    return buildUnit(unit, side, content, leadBonus);
  });
}

export function applyCondition(
  units: BattleUnit[],
  balance: Content["balance"],
  rng: Rng,
): BattleUnit[] {
  if (!(balance.condition.sd > 0)) {
    return units;
  }
  return units.map((unit) => {
    const raw = rng.normal(1, balance.condition.sd);
    const condition = Math.min(balance.condition.max, Math.max(balance.condition.min, raw));
    return {
      ...unit,
      eff: scaleStats(unit.eff, condition),
      duelEff: scaleStats(unit.duelEff, condition),
    };
  });
}

function scaleStats(stats: StatBlock, condition: number): StatBlock {
  const scaled = blankStats();
  for (const stat of STATS) {
    scaled[stat] = stats[stat] * condition;
  }
  return scaled;
}

function aptitudeValue(content: Content, step: number): number {
  const name = STEP_NAME[step];
  if (name === undefined) {
    throw new Error(`bad aptitude step ${step}`);
  }
  return content.balance.aptitude[name];
}

function generalRow(general: GeneralInput, natural: TroopNatural, row: Row): Row {
  if (general.naturalRow !== undefined) {
    return general.naturalRow;
  }
  if (natural === "flank") {
    return row;
  }
  return natural;
}

function troopDef(content: Content, id: TroopId) {
  const troop = content.troops.find((item) => item.id === id);
  if (troop === undefined) {
    throw new Error(`unknown troop ${id}`);
  }
  return troop;
}

function rowOf(cell: CellId): Row {
  const row = cell[0];
  if (row !== "F" && row !== "M" && row !== "B") {
    throw new Error(`bad cell ${cell}`);
  }
  return row;
}

function laneOf(cell: CellId): number {
  return Number(cell.slice(1));
}

function blankStats(): StatBlock {
  return { hp: 0, def: 0, thr: 0, atk: 0, crit: 0, mind: 0, spd: 0, sup: 0 };
}

export type { UnitInput };

/**
 * 데이터 명세 9.2: 공성이면 수비 측(a) 전열 부대의 유효 위협에 defenderThrMult를 곱한다.
 * 4.3의 계산이 끝난 뒤, 컨디션 전에 부른다. 교체로 전열에 들어온 부대에도 부른다.
 */
export function applySiegeThreat(unit: BattleUnit, siege: SiegeOptions | undefined): void {
  if (siege === undefined || unit.side !== "a" || unit.cell[0] !== "F") {
    return;
  }
  unit.eff.thr *= siege.defenderThrMult;
}

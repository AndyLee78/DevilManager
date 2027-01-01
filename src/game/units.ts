import type { Content } from "@content/schema";
import { displayAbility, ROW_TROOP } from "@engine/battle/build";
import type { Row, StatBlock, StatId, TroopId } from "@engine/battle/types";
import type { GeneralState, UnitState } from "./types";

const STATS: readonly StatId[] = ["hp", "def", "thr", "atk", "crit", "mind", "spd", "sup"];

/**
 * 능력 하나를 8능력으로 펼친다: 병종 주 능력 = ability, 나머지 = ability × offStatMult.
 * 데이터 명세 8.1의 두 경로가 같다는 규칙을 그대로 쓴다.
 */
export function statsFromAbility(troop: TroopId, ability: number, content: Content): StatBlock {
  const def = content.troops.find((t) => t.id === troop);
  if (def === undefined) {
    throw new Error(`unknown troop ${troop}`);
  }
  const mains = new Set<StatId>(def.mainStats);
  const off = content.balance.unit.offStatMult;
  return Object.fromEntries(
    STATS.map((s) => [s, mains.has(s) ? ability : ability * off]),
  ) as StatBlock;
}

/** 표시용 능력: 병종 주 능력 3개의 평균(데이터 명세 8.1). */
export function unitAbility(unit: Pick<UnitState, "troop" | "stats">, content: Content): number {
  return displayAbility({ troop: unit.troop, ability: 0, stats: unit.stats }, content);
}

/** 장군 능력(표시용): 자연 열 주 능력 3개의 평균(기획서 6.2, 데이터 명세 9.1). */
export function generalAbility(
  general: Pick<GeneralState, "naturalRow" | "stats">,
  content: Content,
): number {
  return displayAbility(
    { troop: ROW_TROOP[general.naturalRow], ability: 0, stats: general.stats },
    content,
  );
}

/**
 * 능력 하나로 장군을 만든다(데이터 명세 9.4 마이그레이션 규칙): 자연 열 주 능력 3개 = 능력,
 * 나머지 × offStatMult, 통솔 = 교섭 = 능력. 나이는 campaign.generalStartAge(Q-015).
 */
export function generalFromAbility(
  base: { id: string; name: string; ability: number; naturalRow: Row },
  content: Content,
): GeneralState {
  return {
    id: base.id,
    name: base.name,
    age: content.campaign.generalStartAge,
    stats: statsFromAbility(ROW_TROOP[base.naturalRow], base.ability, content),
    lead: base.ability,
    neg: base.ability,
    naturalRow: base.naturalRow,
    origin: "retainer",
    adaptWeeksLeft: 0,
    retired: false,
  };
}

/** 능력과 연대로 본 전력. */
export function powerOf(ability: number, cohesion: number, content: Content): number {
  const c = content.balance.cohesion;
  return ability * (c.base + cohesion / c.divisor);
}

/** 부대 하나의 전력(표시 능력 × 연대 계수). 전력 눈금은 이 값의 평균 / 10이다. */
export function unitPower(u: UnitState, content: Content): number {
  return powerOf(unitAbility(u, content), u.cohesion, content);
}

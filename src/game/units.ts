import type { Content } from "@content/schema";
import { displayAbility } from "@engine/battle/build";
import type { StatBlock, StatId, TroopId } from "@engine/battle/types";
import type { UnitState } from "./types";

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

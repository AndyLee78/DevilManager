import type { Content } from "@content/schema";
import type { StatBlock, StatId } from "@engine/battle/types";
import { rankIndex } from "./levels";
import type { GameState, LineageId } from "./types";

/**
 * 군주 출신(4단계 T37, 기획서 5.1절, 16.2절).
 * 출신은 시작 보정(newGame), 혈통 특성, 군주 능력 프로필을 준다. 출신 권능은 7단계다.
 */

export type LineageDef = Content["campaign"]["lineages"][number];

const STATS: readonly StatId[] = ["hp", "def", "thr", "atk", "crit", "mind", "spd", "sup"];

export function lineageDef(id: LineageId, content: Content): LineageDef {
  const def = content.campaign.lineages.find((l) => l.id === id);
  if (def === undefined) throw new Error(`unknown lineage ${id}`);
  return def;
}

/** 군주의 8능력과 통솔, 교섭. 싸우지 않지만 자식의 시드가 된다(16.2절). */
export interface LordStats {
  stats: StatBlock;
  lead: number;
  neg: number;
}

/**
 * 군주 능력 = 출신 프로필 + 등급 단계 × perRankStep.
 * 프로필: profileTroop의 주 능력 3개(mainNeg면 교섭도)는 main, 나머지는 other.
 * 등급에서 바로 계산하므로 등급이 오르면 다시 계산된다.
 */
export function lordStats(state: Pick<GameState, "lord">, content: Content): LordStats {
  const def = lineageDef(state.lord.lineage, content);
  const { main, other, perRankStep } = content.campaign.lordProfile;
  const step = rankIndex(state.lord.rank, content) * perRankStep;
  const troop = content.troops.find((t) => t.id === def.profileTroop);
  if (troop === undefined) throw new Error(`unknown troop ${def.profileTroop}`);
  const mains = new Set<StatId>(troop.mainStats);
  const stats = Object.fromEntries(
    STATS.map((s) => [s, (mains.has(s) ? main : other) + step]),
  ) as StatBlock;
  return { stats, lead: other + step, neg: (def.mainNeg ? main : other) + step };
}

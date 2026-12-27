import type { Content } from "@content/schema";
import { assignFormation } from "./formation";
import type { CoalitionState, FormationState, GameState, GeneralState, UnitState } from "./types";
import { unitPower } from "./units";

/** 연합군의 편성(T114). 규칙은 coalition.ts, 정찰(T115)은 intel.ts가 이것을 함께 쓴다. */

/** 출전 부대 수(구조 상수, 기획서 6장). */
const SORTIE = 11;

/** 정찰 대상으로서의 연합군. 왕국 id와 겹치지 않는다(T115). */
export const COALITION_ID = "coalition";

export interface Muster {
  units: UnitState[];
  /** 부대 id → 나라. */
  origin: Map<string, string>;
  formation: FormationState;
}

/**
 * 가맹국의 지금 부대에서 전력이 센 11개를 편성하고, 다음으로 센 부대가 예비대다. 여러 나라가 섞여 손발이 맞지
 * 않으므로 연대가 낮다(Q-060). 낮춘 연대는 이 편성에만 있고 나라의 부대는 그대로다.
 */
export function coalitionMuster(state: GameState, c: CoalitionState, content: Content): Muster {
  const origin = new Map<string, string>();
  const all: { unit: UnitState; power: number }[] = [];
  const { cohesion } = content.campaign.coalition;
  for (const id of c.members) {
    for (const own of state.kingdoms[id]!.units) {
      const unit = { ...own, cohesion: Math.max(0, own.cohesion + cohesion) };
      origin.set(unit.id, id);
      all.push({ unit, power: unitPower(unit, content) });
    }
  }
  all.sort((a, b) => b.power - a.power || a.unit.id.localeCompare(b.unit.id));
  const units = all.slice(0, SORTIE + content.balance.substitution.maxReserves).map((x) => x.unit);
  const { cells } = assignFormation(units.slice(0, SORTIE), c.tactic, content, {
    allowShort: true,
  });
  return { units, origin, formation: { cells, reserves: units.slice(SORTIE).map((u) => u.id) } };
}

/** 그 편성의 부대를 맡은 장군. */
export function musterGenerals(state: GameState, c: CoalitionState, m: Muster): GeneralState[] {
  const lead = new Set(m.units.map((u) => u.generalId));
  return c.members.flatMap((id) => state.kingdoms[id]!.generals).filter((g) => lead.has(g.id));
}

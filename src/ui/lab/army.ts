import type { Content } from "@content/schema";
import type { ArmyInput, CellId, Row, TroopId, UnitInput } from "@engine/battle/types";

export type TacticId = keyof Content["tactics"];

export interface WinrateSide {
  tactic: TacticId;
  ability: number;
  cohesion: number;
  generals?: number;
  generalAbility?: number;
  attachPenalty?: boolean;
}

const ROWS: readonly Row[] = ["F", "M", "B"];

/** 데이터 명세 6장: 전열→중열→후열, 레인 4에 가까운 순, 같으면 레인 작은 쪽. */
export function genCells(tactic: Content["tactics"][TacticId], count: number): CellId[] {
  const cells = tactic.map((slot) => slot.cell as CellId);
  return [...cells]
    .sort((left, right) => {
      const rowDelta = ROWS.indexOf(left[0] as Row) - ROWS.indexOf(right[0] as Row);
      if (rowDelta !== 0) {
        return rowDelta;
      }
      const laneLeft = Number(left.slice(1));
      const laneRight = Number(right.slice(1));
      const distDelta = Math.abs(laneLeft - 4) - Math.abs(laneRight - 4);
      if (distDelta !== 0) {
        return distDelta;
      }
      return laneLeft - laneRight;
    })
    .slice(0, count);
}

export function buildWinrateArmy(
  content: Content,
  side: WinrateSide,
  attachCohesion: number,
): ArmyInput {
  const tactic = content.tactics[side.tactic];
  const generalCells = new Set(
    side.generals !== undefined && side.generals > 0 ? genCells(tactic, side.generals) : [],
  );
  const generalAbility = side.generalAbility ?? 0;
  const attach = side.attachPenalty === true;

  const units: UnitInput[] = tactic.map((slot) => {
    const cell = slot.cell as CellId;
    let cohesion = side.cohesion;
    const unit: UnitInput = {
      id: cell,
      troop: slot.troop as TroopId,
      cell,
      ability: side.ability,
      cohesion,
    };
    if (generalCells.has(cell)) {
      if (attach) {
        cohesion = Math.max(0, cohesion + attachCohesion);
        unit.cohesion = cohesion;
      }
      unit.general = {
        id: `general:${cell}`,
        ability: generalAbility,
        lead: generalAbility,
        ...(attach ? { adapting: true } : {}),
      };
    }
    return unit;
  });
  return { units };
}

export function contentWithCondSd(content: Content, condSd: number): Content {
  return {
    ...content,
    balance: {
      ...content.balance,
      condition: { ...content.balance.condition, sd: condSd },
    },
  };
}

import type { Content } from "@content/schema";
import { simulateBattle } from "@engine/battle/simulate";
import type { ArmyInput, CellId, Row, TroopId, UnitInput } from "@engine/battle/types";
import { createRng } from "@engine/rng";

export type TacticId = keyof Content["tactics"];

export interface WinrateSide {
  tactic: TacticId;
  ability: number;
  cohesion: number;
  generals?: number;
  generalAbility?: number;
  attachPenalty?: boolean;
}

export interface WinrateCase {
  id: string;
  description: string;
  a: WinrateSide;
  b: WinrateSide;
  condSd: number;
  battlesPerSide: number;
  expected: number;
  tolerance: number;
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

/** a를 수비로 n전(seedA), 진영을 바꿔 n전(seedB). a 승률 두 값의 평균. */
export function measureBothSides(
  content: Content,
  a: WinrateSide,
  b: WinrateSide,
  battlesPerSide: number,
  condSd: number,
  seedA = 1,
  seedB = 2,
): number {
  const battleContent = contentWithCondSd(content, condSd);
  const attachCohesion = content.balance.general.attachCohesion;
  const armyA = () => buildWinrateArmy(content, a, attachCohesion);
  const armyB = () => buildWinrateArmy(content, b, attachCohesion);

  const asDefender = winRate(battleContent, armyA, armyB, battlesPerSide, seedA, "a");
  // 진영을 바꾸면 b가 수비. 원래 a의 승률은 공격 측(winner === "b") 비율이다.
  const asAttacker = winRate(battleContent, armyB, armyA, battlesPerSide, seedB, "b");
  return (asDefender + asAttacker) / 2;
}

function winRate(
  content: Content,
  makeDefender: () => ArmyInput,
  makeAttacker: () => ArmyInput,
  battles: number,
  seed: number,
  winnerSide: "a" | "b",
): number {
  const rng = createRng(seed);
  let wins = 0;
  for (let index = 0; index < battles; index += 1) {
    const result = simulateBattle(
      {
        a: makeDefender(),
        b: makeAttacker(),
        recordEvents: false,
      },
      content,
      rng,
    );
    if (result.winner === winnerSide) {
      wins += 1;
    }
  }
  return wins / battles;
}

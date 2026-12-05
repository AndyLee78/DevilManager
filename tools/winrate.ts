import type { Content } from "@content/schema";
import { simulateBattle } from "@engine/battle/simulate";
import type { ArmyInput } from "@engine/battle/types";
import { createRng } from "@engine/rng";
import {
  buildWinrateArmy,
  contentWithCondSd,
  genCells,
  type TacticId,
  type WinrateSide,
} from "@ui/lab/army";

export { buildWinrateArmy, contentWithCondSd, genCells };
export type { TacticId, WinrateSide };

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

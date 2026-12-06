import { describe, expect, it } from "vitest";
import { loadContent } from "@content/load";
import type { CellId } from "@engine/battle/types";
import { finishBattle, isFinished, stepRound } from "@engine/battle/simulate";
import { newGame } from "@game/newGame";
import { startPrologueBattle } from "@game/prologue";
import type { GameState, LineageId } from "@game/types";
import { unitAbility } from "@game/units";

/**
 * 4단계 T49 완료 기준: 탈환전 승률. 정석 배치 95% 이상, 자동 채움(새 게임의 편성 그대로) 85% 이상.
 * 정석 배치: 가장 강한 방패를 성주(우두머리) 칸 맞은편에 세운다(캠페인 도입 5절). 첫 도전만 센다.
 */

const content = loadContent();
const LINEAGES: readonly LineageId[] = ["ember", "ironhorn", "shadow", "windmane"];
const SEEDS = 200;

function wins(g: GameState): boolean {
  const s = startPrologueBattle(g, content, { recordEvents: false });
  while (!isFinished(s)) stepRound(s);
  return finishBattle(s).winner === "a";
}

function standard(g: GameState): GameState {
  const n = structuredClone(g);
  const cells = n.player.formation.cells as Partial<Record<CellId, string>>;
  const boss = content.campaign.prologue.army.bossCell as CellId;
  const best = n.player.units
    .filter((u) => u.troop === "shield")
    .sort((a, b) => unitAbility(b, content) - unitAbility(a, content))[0]!;
  const from = (Object.keys(cells) as CellId[]).find((c) => cells[c] === best.id);
  const occupant = cells[boss];
  if (from !== undefined) {
    if (occupant === undefined) delete cells[from];
    else cells[from] = occupant;
  } else {
    n.player.formation.reserves = n.player.formation.reserves.filter((id) => id !== best.id);
    if (occupant !== undefined) n.player.formation.reserves.push(occupant);
  }
  cells[boss] = best.id;
  return n;
}

describe("탈환전 승률 (T49)", () => {
  it(`출신마다 시드 ${SEEDS}개: 정석 배치 95% 이상, 자동 채움 85% 이상`, () => {
    for (const lineage of LINEAGES) {
      let auto = 0;
      let std = 0;
      for (let seed = 1; seed <= SEEDS; seed += 1) {
        const g = newGame(seed, content, lineage);
        if (wins(g)) auto += 1;
        if (wins(standard(g))) std += 1;
      }
      console.log(`탈환전 ${lineage}: 자동 ${auto / SEEDS}, 정석 ${std / SEEDS}`);
      expect(std / SEEDS).toBeGreaterThanOrEqual(0.95);
      expect(auto / SEEDS).toBeGreaterThanOrEqual(0.85);
    }
  });
});

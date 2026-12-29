import type { Content } from "@content/schema";
import { openExpeditions } from "./expeditionRoster";
import { rankAtLeast } from "./levels";
import { isAllied, isOccupied, isTerritory } from "./territory";
import type { GameState } from "./types";

/**
 * 최종전이 열리는 규칙(작업 지시서-최종전 T107, 기획서 21장, Q-048).
 * 모두 순수 함수다. 최종전 여부는 저장하지 않고 그때그때 계산한다.
 */

/** 마지막 왕국에 선포할 수 있는 등급(campaign.levels.finaleRank)인가. */
function finaleOpen(state: GameState, content: Content): boolean {
  return rankAtLeast(state.lord.rank, content.campaign.levels.finaleRank, content);
}

/** 독립 왕국: 플레이어의 영지(멸망·속국)도, 연합군이 빼앗아 다른 나라가 쥔 땅(T114)도, 동맹(T148)도 아닌 왕국. 주둔 전투를 기다리는 속국은 아직 속국이다. */
export function independentKingdoms(state: GameState, content: Content): string[] {
  return content.kingdoms
    .map((k) => k.id)
    .filter((id) => !isTerritory(state, id) && !isOccupied(state, id) && !isAllied(state, id));
}

/** 독립 왕국이 하나만 남았으면 그 왕국. */
export function lastKingdom(state: GameState, content: Content): string | undefined {
  const left = independentKingdoms(state, content);
  return left.length === 1 ? left[0] : undefined;
}

/** 그 왕국으로 가는 원정이 최종전인가. 엔딩을 이미 봤으면 최종전은 다시 없다(T108). */
export function isFinale(state: GameState, kingdomId: string, content: Content): boolean {
  return (
    state.ending === undefined &&
    lastKingdom(state, content) === kingdomId &&
    finaleOpen(state, content)
  );
}

/**
 * 마왕이 되기 전이라 칠 수 없는 마지막 왕국인가. 끝나지 않은 원정이 나가 있는 왕국은 곧 정리될 수 있으므로
 * 남은 수에서 뺀다. 그러지 않으면 원정 둘로 최종전을 건너뛸 수 있다.
 */
export function finaleBlocked(state: GameState, kingdomId: string, content: Content): boolean {
  if (finaleOpen(state, content)) return false;
  const out = new Set(openExpeditions(state).map((e) => e.targetId));
  const left = independentKingdoms(state, content);
  return left.includes(kingdomId) && !left.some((id) => id !== kingdomId && !out.has(id));
}

/**
 * 최종전 원정이 나가 있는가(T114). 원정이 나간 사이 속국이 독립하면 남은 왕국이 둘이 되므로, 배반한 옛 속국은
 * 빼고 센다.
 */
export function finaleOut(state: GameState, content: Content): boolean {
  if (state.ending !== undefined || !finaleOpen(state, content)) return false;
  const left = independentKingdoms(state, content);
  return openExpeditions(state).some(
    (e) =>
      left.includes(e.targetId) &&
      left.every((id) => id === e.targetId || state.kingdoms[id]?.betrayed === true),
  );
}

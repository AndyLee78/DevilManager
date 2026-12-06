import type { Content } from "@content/schema";
import type { GameState } from "./types";

/**
 * 영지(멸망·속국)를 읽는 작은 함수들(3단계 T32). 기획서 10.3절, 18장, 20장.
 * 모두 순수 함수다. 점령 처리 자체는 conquest.ts.
 */

export const HOME = "home";

/** 그 왕국이 플레이어의 영지인가. */
export function isTerritory(state: GameState, kingdomId: string): boolean {
  return state.territories[kingdomId] !== undefined;
}

/** 멸망한 왕국인가. 왕국 AI 처리와 소식에서 빠진다(작업 지시서 T32). */
export function isRuined(state: GameState, kingdomId: string): boolean {
  return state.territories[kingdomId]?.status === "ruined";
}

/**
 * 원정을 선포할 수 있는 왕국인가(기획서 10.3절 인접): 본거지나 영지와 길 하나로 이어져 있고,
 * 그 왕국 자신은 영지가 아니다.
 */
export function isAdjacent(state: GameState, kingdomId: string, content: Content): boolean {
  if (isTerritory(state, kingdomId)) return false;
  const owned = (id: string) => id === HOME || isTerritory(state, id);
  return content.map.edges.some(
    (e) => (e.a === kingdomId && owned(e.b)) || (e.b === kingdomId && owned(e.a)),
  );
}

/**
 * 영지의 계절 수입(기획서 20장): 멸망은 생산의 100%, 속국은 세율만큼.
 * 왕국 id 순서로 [id, 수입]을 돌려준다.
 */
export function territoryIncome(state: GameState, content: Content): [string, number][] {
  return Object.keys(state.territories)
    .sort()
    .map((id): [string, number] => {
      const t = state.territories[id]!;
      const production = content.kingdoms.find((d) => d.id === id)?.production ?? 0;
      const share = t.status === "ruined" ? 1 : (t.tax ?? content.campaign.conquest.vassalTax);
      return [id, production * share];
    });
}

import type { Content, DungeonDef } from "@content/schema";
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
      // 잔당이 일어난 멸망 영지는 진압 전까지 수입이 반이다(기획서 19.1절, T33).
      const remnant =
        t.remnantDungeonId === undefined ? 1 : content.campaign.unrest.remnantIncomeMult;
      return [id, production * share * remnant];
    });
}

/** 잔당 던전 id. 멸망 영지마다 하나다(T33). */
export function remnantId(kingdomId: string): string {
  return `remnant-${kingdomId}`;
}

/** 잔당 던전이면 그 영지의 왕국 id. */
export function remnantKingdom(dungeonId: string): string | undefined {
  return dungeonId.startsWith("remnant-") ? dungeonId.slice("remnant-".length) : undefined;
}

/**
 * 던전 정의. dungeons.json의 던전이거나, 잔당 던전이면 campaign.remnant의 틀로 만든다.
 * 잔당 던전의 지도 위치와 길은 그 영지의 왕국 노드를 쓴다.
 */
export function dungeonDef(id: string, content: Content): DungeonDef | undefined {
  const fixed = content.dungeons.find((d) => d.id === id);
  if (fixed !== undefined) return fixed;
  const kingdomId = remnantKingdom(id);
  if (kingdomId === undefined) return undefined;
  const r = content.campaign.remnant;
  return { id, kind: "remnant", army: r.army, reward: r.reward };
}

/** 길 찾기에 쓰는 노드: 잔당 던전은 그 영지의 왕국 노드다. */
export function mapNodeOf(id: string): string {
  return remnantKingdom(id) ?? id;
}

import type { Content } from "@content/schema";
import { isTerritory } from "./territory";
import type { GameState } from "./types";

/**
 * 볼모가 가문에 있는 동안의 효과(4단계 T40). 반란 판정(vassal.ts)과 리포트 낡음(intel.ts)이 읽는다.
 * 그쪽에서 hostage.ts를 읽으면 import가 돌므로 따로 둔다.
 */

type Held = Pick<GameState, "family" | "player">;

/** 그 왕국 출신 볼모가 가문이나 장군 명부(왕자, T143)에 있는가. */
export function hasHostageFrom(state: Held, kingdomId: string): boolean {
  return (
    state.family.some((m) => m.joinedBy === "hostage" && m.kingdomId === kingdomId) ||
    state.player.generals.some((g) => g.hostage === true && !g.retired && g.homeland === kingdomId)
  );
}

/** 반란 확률 배율: 그 속국 출신 볼모가 있으면 rebelMult. */
export function hostageRebelMult(state: Held, kingdomId: string, content: Content): number {
  return hasHostageFrom(state, kingdomId) ? content.campaign.hostage.rebelMult : 1;
}

/** 정보 등급 하한: 독립국(영지가 아닌 왕국) 출신 볼모가 있으면 intelFloor, 아니면 0. */
export function hostageIntelFloor(state: GameState, kingdomId: string, content: Content): number {
  return hasHostageFrom(state, kingdomId) && !isTerritory(state, kingdomId)
    ? content.campaign.hostage.intelFloor
    : 0;
}

import { isTerritory } from "./territory";
import type { GameState } from "./types";

/**
 * 먼저 치러야 하는 방어전: 반란의 주둔 전투(T33), 연합군 방어전(T114), 용사 원정(T117).
 * 남아 있으면 큰 결정, 원정, 거래, 주둔 바꾸기, 계절 넘기기를 하지 못한다. 이 차례로 먼저 치른다.
 */
export type HomeBattleError = "rebellionPending" | "coalitionPending" | "heroesPending";

/** 연합군이 와서 방어전을 기다리는가. 그사이 반란으로 잃은 땅이면 싸울 것이 없다. */
export function invasionPending(state: GameState): boolean {
  const c = state.coalition;
  return c !== undefined && c.phase === "invading" && isTerritory(state, c.target);
}

/** 용사가 본거지에 와서 방어전을 기다리는가. */
export function heroesPending(state: GameState): boolean {
  return state.heroRaid?.phase === "invading";
}

export function homeBattleError(state: GameState): HomeBattleError | undefined {
  if (state.rebellions.length > 0) return "rebellionPending";
  if (invasionPending(state)) return "coalitionPending";
  return heroesPending(state) ? "heroesPending" : undefined;
}

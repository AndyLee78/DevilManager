import type { Content } from "@content/schema";
import { fillPrinces } from "../princes";
import type { GameState } from "../types";

/**
 * 세이브 25 → 26: 왕자(T143). 이미 성년인 왕자에게 신상을 만든다.
 * 게임 시드와 왕족 id에서만 뽑으므로 게임 rng는 그대로이고, 같은 세이브에서는 늘 같은 사람이 나온다.
 */
export function migrateV25toV26(
  raw: Record<string, unknown>,
  content: Content,
): Record<string, unknown> {
  const next = structuredClone(raw);
  const state = next as unknown as GameState;
  if (typeof state.seed === "number" && state.kingdoms && state.territories && state.player) {
    fillPrinces(state, content);
  }
  return next;
}

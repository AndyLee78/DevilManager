import type { Content } from "@content/schema";
import { sharedTrait } from "../birth";
import type { GameState } from "../types";

/**
 * 세이브 26 → 27: 혈통 각성(T146). 각성한 사람은 없다.
 * 가문의 자식은 어른이 될 때 특성이 지워졌다. 어머니가 가문에 있고 군주와 같은 특성을 지녔으면
 * 확정 유전이라 그 특성을 돌려준다. 나머지는 알 수 없으므로 지어내지 않는다.
 */
export function migrateV26toV27(
  raw: Record<string, unknown>,
  content: Content,
): Record<string, unknown> {
  const next = structuredClone(raw);
  const state = next as unknown as GameState;
  if (!state.player || !state.lord || !Array.isArray(state.family)) return next;
  for (const g of state.player.generals) {
    if (g.origin !== "family" || g.traits !== undefined) continue;
    const mother = state.family.find((m) => g.id.startsWith(`${m.id}-c`));
    const shared = mother === undefined ? undefined : sharedTrait(state, mother, content);
    if (shared !== undefined) g.traits = [shared];
  }
  return next;
}

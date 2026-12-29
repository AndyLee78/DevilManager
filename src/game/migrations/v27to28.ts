import type { Content } from "@content/schema";
import { lineageDef } from "../lineage";
import { personTraits } from "../portraits";
import type { GameState } from "../types";

/**
 * 세이브 27 → 28: 외교 혼인과 동맹(T148). 동맹은 없다.
 * 가문의 자식은 어른이 될 때 성별이 지워졌다. 이름의 끝 음절이 성별을 알려 주므로 그것으로 되찾는다.
 * 이름으로 알 수 없으면 지어내지 않고 비워 둔다.
 */
export function migrateV27toV28(
  raw: Record<string, unknown>,
  content: Content,
): Record<string, unknown> {
  const next = structuredClone(raw);
  const state = next as unknown as GameState;
  if (!state.player || !state.lord) return next;
  const { culture } = lineageDef(state.lord.lineage, content);
  for (const g of state.player.generals) {
    if (g.origin !== "family" || g.sex !== undefined) continue;
    const sex = personTraits(g.name, [culture], content)?.sex;
    if (sex !== undefined) g.sex = sex;
  }
  return next;
}

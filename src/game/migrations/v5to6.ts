import type { Content } from "@content/schema";
import { createRng } from "@engine/rng";
import { generateKingdom } from "../kingdomGen";
import { assignPortraits } from "../portraits";
import { nameBookOf, seedRoyals } from "../royals";
import type { GameState } from "../types";

/**
 * 세이브 5 → 6(5단계 T50): 지도 12국.
 * - 세이브에 없는 왕국을 새 게임과 같은 규칙(kingdoms.json의 seed)으로 만들어 넣는다. 이름은 세이브에
 *   이미 있는 이름과 겹치지 않게 고른다. 왕족 명부는 게임 rng에서 `world`로 갈라 새 왕국에만 채운다.
 *   게임 rng는 그대로다. 이미 있는 왕국, 영지, 리포트는 건드리지 않는다.
 * - 세이브에 없는 던전(사엘 바닷길, 메리단 대상로)을 보상 기록 없이 더한다.
 * - 새 왕국 장군에 초상을 붙인다(이미 붙은 초상은 그대로).
 * 이미 있는 칸은 건드리지 않으므로 두 번 적용해도 결과가 같다.
 */

type Raw = Record<string, unknown>;

function isRecord(v: unknown): v is Raw {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

export function migrateV5toV6(raw: Raw, content: Content): Raw {
  const next = structuredClone(raw);
  if (!isRecord(next.kingdoms) || !isRecord(next.dungeons) || !Array.isArray(next.rngState)) {
    return next;
  }
  // 이 단계의 다른 칸은 5 형식 그대로라 GameState로 읽어도 된다.
  const state = next as unknown as GameState;
  const book = nameBookOf(state);
  const added = new Set<string>();
  for (const def of content.kingdoms) {
    if (state.kingdoms[def.id] !== undefined) continue;
    state.kingdoms[def.id] = generateKingdom(def, content, book);
    added.add(def.id);
  }
  if (added.size > 0) {
    seedRoyals(state, content, createRng(state.rngState).fork("world"), book, added);
    assignPortraits(state, content, { princesses: false });
  }
  for (const def of content.dungeons) {
    if (state.dungeons[def.id] === undefined) {
      state.dungeons[def.id] = { id: def.id, lastRewardAt: null };
    }
  }
  return next;
}

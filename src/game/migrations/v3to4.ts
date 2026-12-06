import type { Content } from "@content/schema";
import { createRng } from "@engine/rng";
import { nameBookOf, seedRoyals } from "../royals";
import type { GameState } from "../types";

/**
 * 세이브 3 → 4(4단계 T38, 데이터 명세 10.2).
 * - 왕국마다 왕족 명부를 새로 만든다(시작 명부와 같은 규칙). 멸망 왕국은 빈 명부.
 *   난수는 세이브의 게임 rng에서 `royals`로 갈라 쓰고 게임 rng는 그대로다.
 * - 등급 2 이상 리포트에 왕족 칸을 빈 채로 더한다. 찍을 때는 명부가 없었다.
 * 이미 명부가 있는 왕국과 칸이 있는 리포트는 건드리지 않으므로 두 번 적용해도 결과가 같다.
 */

type Raw = Record<string, unknown>;

function isRecord(v: unknown): v is Raw {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

export function migrateV3toV4(raw: Raw, content: Content): Raw {
  const next = structuredClone(raw);
  if (isRecord(next.kingdoms)) {
    for (const k of Object.values(next.kingdoms)) {
      if (!isRecord(k) || Array.isArray(k.royals)) continue;
      k.royals = [];
      k.royalSeq = 0;
    }
  }
  if (isRecord(next.intel)) {
    for (const r of Object.values(next.intel)) {
      const snap = isRecord(r) ? r.snapshot : undefined;
      if (!isRecord(snap) || typeof snap.level !== "number" || snap.level < 2) continue;
      if (!Array.isArray(snap.adultPrincesses)) snap.adultPrincesses = [];
      if (!Array.isArray(snap.minorRoyals)) snap.minorRoyals = [];
    }
  }
  // 명부가 빈 왕국만 채운다. 이 단계에서 다른 칸은 3 형식 그대로라 GameState로 읽어도 된다.
  const state = next as unknown as GameState;
  if (Array.isArray(state.rngState) && isRecord(next.kingdoms) && isRecord(next.territories)) {
    const fresh = Object.values(state.kingdoms).every((k) => k.royalSeq === 0);
    if (fresh) {
      seedRoyals(state, content, createRng(state.rngState).fork("royals"), nameBookOf(state));
    }
  }
  return next;
}

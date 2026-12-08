import type { Content } from "@content/schema";
import { assignPortraits } from "../portraits";
import type { GameState } from "../types";

/**
 * 세이브 11 → 12: 성년 공주와 가문 배우자의 초상.
 * 신상(`profile`)에 `portraitId`를 붙이고, 등급 4 리포트의 공주에게 옮겨 적는다. 고르는 법은 새 게임과 같은
 * 해시(왕족 id)라 rng를 쓰지 않는다. 이미 붙은 초상은 그대로라 두 번 적용해도 결과가 같다.
 */

type Raw = Record<string, unknown>;

function isRecord(v: unknown): v is Raw {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

export function migrateV11toV12(raw: Raw, content: Content): Raw {
  const next = structuredClone(raw);
  if (!isRecord(next.kingdoms) || !Array.isArray(next.family) || !isRecord(next.intel)) return next;
  // 이 단계의 다른 칸은 11 형식 그대로라 GameState로 읽어도 된다.
  assignPortraits(next as unknown as GameState, content);
  return next;
}

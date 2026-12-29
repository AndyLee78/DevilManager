import { expect } from "vitest";

/**
 * 시련 던전(T147)이 없던 저장에 채운 칸을 뺀 복사본. 채운 값이 아직 들어간 적 없는 던전인지도 함께 본다.
 * 옛 저장이 그 칸 말고는 그대로인지 견줄 때 쓴다.
 */
export function withoutTrial<T>(value: T): T {
  const next = structuredClone(value) as { dungeons: Record<string, unknown> };
  expect(next.dungeons.clanTomb).toEqual({ id: "clanTomb", lastRewardAt: null });
  delete next.dungeons.clanTomb;
  return next as T;
}

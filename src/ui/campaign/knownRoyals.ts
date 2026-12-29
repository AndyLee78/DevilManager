import type { GameState, PrinceDetail, PrincessDetail, PrincessSighting } from "@game/types";

/** 리포트에서 아는 성년 왕족. 등급 4면 이름과 초상까지. */
export interface KnownRoyal {
  prince: boolean;
  p: PrincessSighting | PrincessDetail | PrinceDetail;
}

/** 리포트 스냅샷(등급 2 이상)에서 아는 성년 공주와 왕자. */
export function knownRoyals(game: GameState, kingdomId: string): KnownRoyal[] {
  const snap = game.intel[kingdomId]?.snapshot;
  if (snap === undefined || snap.level === 0 || snap.level === 1) return [];
  return [
    ...snap.adultPrincesses.map((p) => ({ prince: false, p })),
    ...(snap.adultPrinces ?? []).map((p) => ({ prince: true, p })),
    // 우리가 보낸 사람과 혼인한 왕족은 사진에 남아 있어도 뺀다(T148).
  ].filter((x) => x.p.royalId !== game.alliance?.spouse.id);
}

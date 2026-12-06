import type { Expedition, GameState } from "./types";

/**
 * 원정에 나가 있는 부대 전부: 출전, 예비, 그리고 야전에서 이탈해 공성에는 못 나오지만
 * 원정과 함께 돌아오는 부대(3단계 T31). 훈련, 적응, 병영 명령은 이 목록으로 「원정 중」을 가린다.
 */
export function expeditionMembers(exp: Expedition): string[] {
  return [...exp.units, ...exp.reserves, ...(exp.siege?.playerOut ?? [])];
}

/** 그 부대가 끝나지 않은 원정에 나가 있는가. */
export function awayOnExpedition(state: GameState, unitId: string): boolean {
  const e = state.expedition;
  return e !== null && e.phase !== "done" && expeditionMembers(e).includes(unitId);
}

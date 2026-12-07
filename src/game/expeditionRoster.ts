import type { Expedition, GameState } from "./types";

/**
 * 원정에 나가 있는 부대 전부: 출전, 예비, 그리고 야전에서 이탈해 공성에는 못 나오지만
 * 원정과 함께 돌아오는 부대(3단계 T31). 훈련, 적응, 병영 명령은 이 목록으로 「원정 중」을 가린다.
 */
export function expeditionMembers(exp: Expedition): string[] {
  return [...exp.units, ...exp.reserves, ...(exp.siege?.playerOut ?? [])];
}

/** 끝나지 않은 원정, 선포 순서(5단계 T52 「2개 전선」). */
export function openExpeditions(state: GameState): Expedition[] {
  return state.expeditions.filter((e) => e.phase !== "done");
}

/** 그 부대가 끝나지 않은 원정에 나가 있는가. */
export function awayOnExpedition(state: GameState, unitId: string): boolean {
  return openExpeditions(state).some((e) => expeditionMembers(e).includes(unitId));
}

/** 공성을 기다리는가(야전 승리 다음 주가 되었고 아직 치르지 않음). */
export function siegePending(exp: Expedition | null | undefined): boolean {
  return (
    exp != null && exp.phase === "siege" && exp.weeksLeftInPhase <= 0 && exp.result === undefined
  );
}

/** 전투(야전 또는 공성)를 기다리는가. 배치와 전투 시작은 이때만 된다. */
export function battlePending(exp: Expedition | null | undefined): boolean {
  return exp != null && ((exp.phase === "battle" && exp.result === undefined) || siegePending(exp));
}

/** 지금 치를 전투의 원정: 전투를 기다리는 원정 중 선포 순서가 가장 앞선 것(5단계 T52). */
export function battleExpedition(state: GameState): Expedition | undefined {
  return openExpeditions(state).find((e) => battlePending(e));
}

/** 점령 선택(T32)을 기다리는 원정 중 선포 순서가 가장 앞선 것. */
export function conquestExpedition(state: GameState): Expedition | undefined {
  return openExpeditions(state).find((e) => e.phase === "conquest");
}

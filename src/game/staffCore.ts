import type { Content } from "@content/schema";
import type { GameState, GeneralState, StaffRole } from "./types";

/**
 * 참모 효율(5단계 T57). 훈련·가문·정찰·속국 쪽이 staff.ts를 거치지 않고 효율만 읽도록 따로 둔다.
 * 자세한 규칙은 staff.ts.
 */

/** 자리의 능력: 교관·총독은 통솔, 집사·첩보관은 교섭(기획서 4.2절). */
function staffStat(general: GeneralState, role: StaffRole): number {
  return role === "drill" || role === "governor" ? general.lead : general.neg;
}

export function staffMember(state: GameState, role: StaffRole): GeneralState | undefined {
  const id = state.staff.seats[role];
  return id === undefined ? undefined : state.player.generals.find((g) => g.id === id);
}

/** 그 자리의 실행 효율. 빈 자리 70%, 참모가 있으면 100%에 능력 보정. */
export function staffEfficiency(state: GameState, role: StaffRole, content: Content): number {
  const s = content.campaign.staff;
  const g = staffMember(state, role);
  if (g === undefined) return s.emptyEfficiency;
  return 1 + (staffStat(g, role) - s.statBase) * s.perPoint;
}

export function delegated(state: GameState, role: StaffRole): boolean {
  return state.staff.delegate[role] === true;
}

/** 위임한 일의 결과에 곱하는 값. 위임을 끄면 1(직접 고른 방침 그대로). */
export function delegationMult(state: GameState, role: StaffRole, content: Content): number {
  return delegated(state, role) ? staffEfficiency(state, role, content) : 1;
}

/** 위임한 집사의 효율(가문 친밀 상승량). */
export function stewardEfficiency(state: GameState, content: Content): number {
  return delegationMult(state, "steward", content);
}

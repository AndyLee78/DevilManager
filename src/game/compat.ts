import type { Content } from "@content/schema";
import { sharedTrait } from "./birth";
import { isRuined } from "./territory";
import type { FamilyMember, GameState } from "./types";

/**
 * 부부 상성(2026-12-07 개정, 기획서 16장). 아이가 생길 확률을 정한다(품질은 친밀).
 * 숨은 수치를 두지 않고 이미 있는 것으로 정한다. 보통(0)에서 시작해 요인을 더한다.
 * - 배우자의 혈통 특성이 군주 출신의 특성과 같다: compat.shared
 * - 원한이 남아 있다(비틀린 긍지가 되면 사라진다): compat.grudge
 * - 출신 왕조가 멸망했다: compat.ruined. 첫 볼모의 성채(KEEP_ID)는 왕조가 아니라 멸망도 아니다.
 * 합이 1 이상이면 높음, -1 이하면 낮음, 0이면 보통(구조 상수).
 */

export type CompatGrade = "low" | "mid" | "high";
export type CompatReason = "shared" | "grudge" | "ruined";

export interface Compatibility {
  grade: CompatGrade;
  /** 더해진 요인(화면이 이유로 보인다). 요인 순서는 위 목록 순서. */
  reasons: CompatReason[];
}

export function compatibility(
  state: GameState,
  member: FamilyMember,
  content: Content,
): Compatibility {
  const c = content.campaign.birth.compat;
  const reasons: CompatReason[] = [];
  if (sharedTrait(state, member, content) !== undefined) reasons.push("shared");
  if (member.grudge === true) reasons.push("grudge");
  if (isRuined(state, member.kingdomId)) reasons.push("ruined");
  const sum = reasons.reduce((a, r) => a + c[r], 0);
  const grade: CompatGrade = sum >= 1 ? "high" : sum <= -1 ? "low" : "mid";
  return { grade, reasons };
}

/** 부부의 시간 1회의 출생 확률. */
export function birthChance(state: GameState, member: FamilyMember, content: Content): number {
  return content.campaign.birth.compat.chance[compatibility(state, member, content).grade];
}

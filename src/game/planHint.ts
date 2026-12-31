import type { Content } from "@content/schema";
import type { CellId } from "@engine/battle/types";
import type { DeployView } from "./deployView";
import { classifyTactic } from "./expedition";
import { alreadyGood, isOblique, tacticAdvice } from "./tacticAdvice";
import type { TacticId } from "./types";

/**
 * 「작전 고르기」의 첫 줄(T160). 무엇을 고르면 좋은지와 그 까닭의 갈래를 정한다. 말은 화면이 붙인다.
 * 배치 화면이 아는 것(리포트)만 쓰고, 승률은 셈하지 않는다.
 */
export type PlanHint =
  /** 용사(T118)에게는 전술이 없다. */
  | { kind: "heroes" }
  /** 던전은 정찰할 수 없어 적의 전술을 미리 모른다. */
  | { kind: "dungeon" }
  | { kind: "unknown" }
  /** 지금 편성이 이미 유리하다. now는 지금 편성에 가장 가까운 전술이다. */
  | { kind: "already"; now: TacticId; enemy: TacticId }
  /** tactics 가운데 하나가 낫다. */
  | { kind: "better"; tactics: readonly TacticId[]; enemy: TacticId };

const OBLIQUES: readonly TacticId[] = ["obliqueLeft", "obliqueRight"];

export function planHint(
  view: DeployView,
  current: Partial<Record<CellId, string>>,
  content: Content,
): PlanHint {
  if (view.targetKind === "heroes") return { kind: "heroes" };
  const advice = tacticAdvice(view, content);
  const enemy = advice.enemy?.tactic;
  if (enemy === undefined) return { kind: view.targetKind === "dungeon" ? "dungeon" : "unknown" };
  const now = classifyTactic({ cells: current, reserves: [] }, content);
  if (alreadyGood(now, advice)) return { kind: "already", now, enemy };
  // 뚜렷이 이기는 기본 전술이 없는 연대에서도 사선은 고루 선 적에 강하다(기획서 13.7절).
  return { kind: "better", tactics: advice.good === undefined ? OBLIQUES : [advice.good], enemy };
}

/** 까닭 문장의 열쇠. 사선이 고루 선 적을 이기는 까닭은 상대가 누구든 같다. */
export function planReason(ours: TacticId, enemy: TacticId): string {
  return isOblique(ours) && !isOblique(enemy) ? "oblique" : `${ours}.${enemy}`;
}

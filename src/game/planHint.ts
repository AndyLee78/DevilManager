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
  /**
   * tactics 가운데 하나가 낫다. passed는 상성으로는 이기지만 우리 부대가 덜 맞아 권하지 않은 전술과,
   * 그렇게 세웠을 때 본래 자리가 아닌 부대 수다(T174).
   */
  | {
      kind: "better";
      tactics: readonly TacticId[];
      enemy: TacticId;
      passed?: { tactic: TacticId; out: number };
    };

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
  const counter = advice.counters[enemy];
  return {
    kind: "better",
    tactics: advice.picks,
    enemy,
    ...(counter === undefined || advice.picks.includes(counter)
      ? {}
      : { passed: { tactic: counter, out: advice.out[counter]! } }),
  };
}

/** 까닭 문장의 열쇠. 사선이 고루 선 적을 이기는 까닭은 상대가 누구든 같다. */
export function planReason(ours: TacticId, enemy: TacticId): string {
  return isOblique(ours) && !isOblique(enemy) ? "oblique" : `${ours}.${enemy}`;
}

import type { Content } from "@content/schema";
import type { CellId } from "@engine/battle/types";
import type { DeployView } from "./deployView";
import { classifyTactic } from "./expedition";
import { MIRROR_TACTIC, outOfPlace, TACTIC_IDS } from "./formation";
import type { TacticId } from "./types";

/**
 * 배치 화면의 전술 조언(T92). 연대에 따라 기본 셋의 상성이 달라진다(기획서 13.7절, campaign.json tacticMatchups).
 * 권하는 것은 유리한 전술 가운데 우리 부대가 본래 자리에 가장 많이 서는 것이다(T174). 상성이 맞아도 설 병종이 없으면 진다.
 * 적의 전술과 연대는 배치 화면의 요약(DeployView)에 있는 것, 곧 리포트로 아는 것만 쓴다.
 */

export interface TacticAdvice {
  /** 아는 적의 전술. seen이면 보이는 칸에서, 아니면 「자주 쓰는 전술」에서 왔다. */
  enemy?: { tactic: TacticId; seen: boolean };
  /** 우리 출전 부대의 평균 연대. */
  ours: number;
  /** 리포트의 연대 구간으로 어림한 적의 평균 연대. 모르면 없다. */
  theirs?: number;
  /** 이 연대에서 키의 전술을 이기는 전술. 뚜렷한 것이 없으면 빠져 있다. */
  counters: Partial<Record<TacticId, TacticId>>;
  /** 적의 전술에 유리하고 우리 부대로 가장 잘 설 수 있는 전술. 똑같이 좋으면 picks에 함께 있다. */
  good?: TacticId;
  picks: readonly TacticId[];
  /** 전술마다, 우리 부대로 세우면 본래 자리가 아닌 부대 수. 적의 전술을 모르면 비어 있다. */
  out: Partial<Record<TacticId, number>>;
}

/** 두 군대 중 높은 쪽의 연대가 속한 구간의 상성. */
export function countersAt(
  cohesion: number,
  content: Content,
): Partial<Record<TacticId, TacticId>> {
  const rows = content.campaign.tacticMatchups;
  return (rows.filter((r) => cohesion >= r.minCohesion).at(-1) ?? rows[0]!).counters;
}

export function isOblique(tactic: TacticId): boolean {
  return MIRROR_TACTIC[tactic] !== undefined;
}

/** 그 적에게 유리한 전술: 상성이 이기는 것과, 고루 선 적 앞의 사선(기획서 13.7절). */
function favorable(enemy: TacticId, counters: TacticAdvice["counters"]): TacticId[] {
  return TACTIC_IDS.filter((x) => x === counters[enemy] || (isOblique(x) && !isOblique(enemy)));
}

/** 지금 모양이 이미 유리한가. 유리한 전술이고, 권하는 전술만큼 부대가 본래 자리에 선다. */
export function alreadyGood(now: TacticId, { enemy, counters, good, out }: TacticAdvice): boolean {
  if (enemy === undefined || good === undefined) return false;
  return favorable(enemy.tactic, counters).includes(now) && out[now]! <= out[good]!;
}

/** 유리한 전술 가운데 부대가 본래 자리에 가장 많이 서는 것들. 같으면 상성이 이기는 전술이 먼저다. */
function bestFit(
  view: DeployView,
  enemy: TacticId,
  counters: TacticAdvice["counters"],
  content: Content,
): Pick<TacticAdvice, "picks" | "out"> {
  const units = view.pool.map((u) => ({ ...u, aptitudeBonus: {} }));
  const out = Object.fromEntries(
    TACTIC_IDS.map((x) => [x, outOfPlace(units, x, content)]),
  ) as Record<TacticId, number>;
  const all = favorable(enemy, counters);
  const least = Math.min(...all.map((x) => out[x]));
  const top = all.filter((x) => out[x] === least);
  const counter = counters[enemy];
  return { picks: counter !== undefined && top.includes(counter) ? [counter] : top, out };
}

export function tacticAdvice(view: DeployView, content: Content): TacticAdvice {
  const cohesion = new Map(view.pool.map((u) => [u.id, u.cohesion]));
  const fielded = Object.values(view.formation.cells).map((id) => cohesion.get(id) ?? 0);
  const ours = fielded.reduce((s, c) => s + c, 0) / Math.max(1, fielded.length);
  const e = view.enemy;
  const theirs = e.cohesion;
  // 용사(T118)는 너덧 사람이라 전술이 없다. 상성 대신 겹침을 피하는 것이 답이다.
  const enemy =
    view.targetKind === "heroes"
      ? undefined
      : e.kind === "silhouette"
        ? {
            tactic: classifyTactic(
              { cells: e.cells as Partial<Record<CellId, never>>, reserves: [] },
              content,
            ),
            seen: true,
          }
        : e.usualTactic === undefined
          ? undefined
          : { tactic: e.usualTactic, seen: false };
  const counters = countersAt(Math.max(ours, theirs ?? ours), content);
  const { picks, out } =
    enemy === undefined ? { picks: [], out: {} } : bestFit(view, enemy.tactic, counters, content);
  const good = picks[0];
  return {
    ours,
    counters,
    picks,
    out,
    ...(theirs === undefined ? {} : { theirs }),
    ...(enemy === undefined ? {} : { enemy }),
    ...(good === undefined ? {} : { good }),
  };
}

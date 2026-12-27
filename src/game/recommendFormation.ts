import type { Content } from "@content/schema";
import type { BattleUnit, CellId } from "@engine/battle/types";
import type { DeployView } from "./deployView";
import { duelForecaster, fieldUnits, type DuelForecast } from "./duelForecast";
import { classifyTactic } from "./expedition";
import { assignCells, assignFormation, MIRROR_TACTIC } from "./formation";
import { tacticAdvice } from "./tacticAdvice";
import type { FormationState, GameState, TacticId, UnitState } from "./types";

/**
 * 추천 배치(T95). 배치 화면에서 단추를 눌렀을 때만 부른다. 배치 화면이 아는 것(DeployView와 리포트)만 쓴다.
 * - 적의 칸을 알면: 지금 칸 모양 그대로 두고 부대끼리 자리를 바꾼다. 결투의 유불리를 함께 본다.
 *   용사(T118)의 칸을 알면 겹친 부대를 먼저 빈칸으로 비킨다(기획서 21.2절).
 * - 적의 전술만 알면: 그 전술에 유리한 전술로 세운다. 이미 유리한 모양이면 그대로 둔다.
 * - 아무것도 모르면: 지금 칸 모양 그대로, 부대가 제 힘을 내는 칸에 세운다.
 * 모의 전투는 하지 않는다. 승률은 셈하지도 보이지도 않는다.
 */

type Cells = Partial<Record<CellId, string>>;

export interface Recommendation {
  formation: FormationState;
  /** 무엇을 알고 골랐는가. */
  basis: "cells" | "heroes" | "tactic" | "none";
  /** 유리한 전술로 모양을 바꿨으면 그 전술. */
  tactic?: TacticId;
  /** 바꾸기 전과 뒤의 결투 예상. 적의 칸을 모르면 비어 있다. */
  before: DuelForecast[];
  after: DuelForecast[];
  /** 자리가 바뀌거나 새로 나온 부대 수. 0이면 이미 추천과 같다. */
  moved: number;
}

export function recommendFormation(
  state: GameState,
  view: DeployView,
  current: Cells,
  content: Content,
): Recommendation | undefined {
  const ids = new Set(view.pool.map((u) => u.id));
  const units = state.player.units.filter((u) => ids.has(u.id));
  if (units.length < view.fieldSize || view.fieldSize === 0) return undefined;

  const seesCells = view.enemy.kind === "silhouette";
  const now = classifyTactic({ cells: current, reserves: [] }, content);
  const good = seesCells ? undefined : betterTactic(view, now, content);
  const full = Object.keys(current).length === view.fieldSize;
  // 모양을 그대로 둘 수 있으면 그 칸들, 아니면(전술을 바꾸거나 빈칸이 있으면) 전술의 칸들이다.
  const keeps = good === undefined && full;
  const plain = Object.keys(
    keeps ? current : assignFormation(units, good ?? now, content, { allowShort: true }).cells,
  ) as CellId[];
  const avoids = view.targetKind === "heroes" && view.enemy.kind === "silhouette";
  const shape =
    avoids && view.enemy.kind === "silhouette"
      ? stepAside(plain, new Set(Object.keys(view.enemy.cells) as CellId[]))
      : plain;

  const mains = new Map(content.troops.map((t) => [t.id, t.mainStats]));
  const strength = (u: BattleUnit): number => {
    const stats = mains.get(u.troop)!;
    return stats.reduce((s, k) => s + u.eff[k], 0) / stats.length;
  };
  const forecast = duelForecaster(state, view, content);
  const duel = content.balance.duel;
  /** 결투가 그 부대의 힘에 남기는 몫(기획서 13.2절): 이기면 피해 보너스, 지면 체력 손실. */
  const share: Record<DuelForecast["mark"], number> = {
    good: 1 + duel.initiativeBonus,
    even: 1,
    bad: 1 - duel.lossHpRatio,
    unknown: 1,
  };
  const score = (cells: Cells): number => {
    const ours = fieldUnits(state, cells, content);
    const marks = new Map(forecast(ours).map((d) => [d.cell, d.mark]));
    return ours.reduce((s, u) => s + strength(u) * share[marks.get(u.cell) ?? "even"], 0);
  };

  const starts = [assignCells(units, shape, content).cells];
  // 직접 짠 배치가 더 나을 수 있다. 거기서도 출발해 나은 쪽을 고른다.
  if (keeps && shape.every((c) => c in current)) starts.push({ ...current });
  let best: { cells: Cells; score: number } | undefined;
  for (const start of starts) {
    const top = climb(start, units, score);
    if (best === undefined || top.score > best.score) best = top;
  }
  const cells = best!.cells;
  const used = new Set(Object.values(cells));
  const reserves = units
    .filter((u) => !used.has(u.id))
    .sort((a, b) => b.cohesion - a.cohesion)
    .slice(0, view.maxReserves)
    .map((u) => u.id);
  return {
    formation: { cells, reserves },
    basis: avoids ? "heroes" : seesCells ? "cells" : good === undefined ? "none" : "tactic",
    ...(good === undefined ? {} : { tactic: good }),
    before: forecast(fieldUnits(state, current, content)),
    after: forecast(fieldUnits(state, cells, content)),
    moved: (Object.keys(cells) as CellId[]).filter((c) => cells[c] !== current[c]).length,
  };
}

const LANES = [1, 2, 3, 4, 5, 6, 7] as const;
const ROWS = ["M", "B", "F"] as const;

/** 상대와 겹친 칸을 같은 열의 가장 가까운 빈칸으로 옮긴다. 같은 열이 차면 다른 열로 간다. */
function stepAside(shape: readonly CellId[], foe: ReadonlySet<CellId>): CellId[] {
  const taken = new Set<CellId>([...foe, ...shape]);
  return shape.map((cell) => {
    if (!foe.has(cell)) return cell;
    const lane = Number(cell.slice(1));
    const near = [...LANES].sort((a, b) => Math.abs(a - lane) - Math.abs(b - lane));
    const to = [cell[0]!, ...ROWS]
      .flatMap((row) => near.map((l) => `${row}${l}` as CellId))
      .find((c) => !taken.has(c));
    if (to === undefined) return cell;
    taken.add(to);
    return to;
  });
}

/** 모양을 바꿀 만한 유리한 전술. 지금 모양이 이미 유리하면(그 전술이거나, 고루 선 적 앞의 사선) 없다. */
function betterTactic(view: DeployView, now: TacticId, content: Content): TacticId | undefined {
  const { enemy, good } = tacticAdvice(view, content);
  if (enemy === undefined || good === undefined || good === now) return undefined;
  const oblique = (t: TacticId) => MIRROR_TACTIC[t] !== undefined;
  return oblique(now) && !oblique(enemy.tactic) ? undefined : good;
}

/** 두 칸의 부대를 맞바꾸거나 쉬는 부대를 넣어 가장 나아지는 한 수를, 더 나아지지 않을 때까지 둔다. */
function climb(
  start: Cells,
  units: readonly UnitState[],
  score: (cells: Cells) => number,
): { cells: Cells; score: number } {
  const spots = (Object.keys(start) as CellId[]).sort();
  let at = { cells: start, score: score(start) };
  for (;;) {
    const fielded = new Set(Object.values(at.cells));
    const bench = units.filter((u) => !fielded.has(u.id)).map((u) => u.id);
    let next = at;
    const consider = (cells: Cells) => {
      const s = score(cells);
      if (s > next.score) next = { cells, score: s };
    };
    spots.forEach((a, i) => {
      for (const b of spots.slice(i + 1)) {
        consider({ ...at.cells, [a]: at.cells[b]!, [b]: at.cells[a]! });
      }
      for (const id of bench) consider({ ...at.cells, [a]: id });
    });
    if (next === at) return at;
    at = next;
  }
}

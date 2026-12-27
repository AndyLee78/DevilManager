import type { Content } from "@content/schema";
import type { CellId } from "@engine/battle/types";
import { classifyTactic } from "./expedition";
import { awayOnExpedition } from "./expeditionRoster";
import { unitAptitude } from "./formation";
import type { FormationState, GameState, UnitState } from "./types";
import { garrisonOf } from "./vassal";

/** 영지나 본거지에서 막는 전투의 배치. 연합군 방어전(T114)과 용사 원정(T117)이 함께 쓴다. */

/** 출전 부대 수(구조 상수, 기획서 6장). */
const SORTIE = 11;

/** 막으러 나올 수 있는 부대: 원정에 나갔거나 다른 곳에 주둔한 부대를 뺀 전부. land가 없으면 본거지다. */
export function defendersAt(state: GameState, land?: string): UnitState[] {
  return state.player.units.filter((u) => {
    if (awayOnExpedition(state, u.id)) return false;
    const post = garrisonOf(state, u.id);
    return post === undefined || post === land;
  });
}

/**
 * 기본 배치: 본거지 편성에서 나올 수 있는 부대는 그 자리에 두고, 빈 칸은 남은 부대 가운데 그 칸 적성이
 * 가장 높은 부대(같으면 연대가 높은 부대)로 채운다. 예비대는 본거지 예비대, 주둔 부대, 나머지 순이다.
 */
export function defaultDefense(
  state: GameState,
  units: readonly UnitState[],
  content: Content,
): FormationState {
  const free = new Map(units.map((u) => [u.id, u]));
  const f = state.player.formation;
  const need = Math.min(SORTIE, free.size);
  const cells: Partial<Record<CellId, string>> = {};
  const empty: CellId[] = [];
  for (const [cell, id] of Object.entries(f.cells) as [CellId, string][]) {
    if (free.delete(id)) cells[cell] = id;
    else empty.push(cell);
  }
  for (const slot of content.tactics[classifyTactic(f, content)]) {
    const cell = slot.cell as CellId;
    if (cells[cell] === undefined && !empty.includes(cell)) empty.push(cell);
  }
  const rank = (u: UnitState) =>
    f.reserves.includes(u.id) ? 0 : garrisonOf(state, u.id) !== undefined ? 1 : 2;
  const bench = [...free.values()].sort((a, b) => rank(a) - rank(b));
  for (const cell of empty) {
    if (Object.keys(cells).length >= need) break;
    const best = bench.reduce((p, q) => {
      const d = unitAptitude(q, cell, content) - unitAptitude(p, cell, content);
      return d > 0 || (d === 0 && q.cohesion > p.cohesion) ? q : p;
    });
    cells[cell] = best.id;
    bench.splice(bench.indexOf(best), 1);
  }
  return {
    cells,
    reserves: bench.slice(0, content.balance.substitution.maxReserves).map((u) => u.id),
  };
}

/** 고른 배치를 쓸 수 없는 까닭. 쓸 수 있으면 undefined. */
export function defenseError(
  cells: Partial<Record<CellId, string>>,
  reserves: readonly string[],
  units: readonly UnitState[],
  content: Content,
): string | undefined {
  const pool = new Set(units.map((u) => u.id));
  const fielded = Object.values(cells).filter((id): id is string => id !== undefined);
  if (fielded.length !== Math.min(SORTIE, pool.size)) return "sortieCount";
  if (reserves.length > content.balance.substitution.maxReserves) return "reserveCount";
  const all = [...fielded, ...reserves];
  if (new Set(all).size !== all.length) return "duplicateUnit";
  if (!all.every((id) => pool.has(id))) return "unknownUnit";
  if (!Object.keys(cells).every((cell) => /^[FMB][1-7]$/.test(cell))) return "badCell";
  return undefined;
}

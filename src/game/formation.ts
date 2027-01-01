import type { Content } from "@content/schema";
import { aptStep } from "@engine/battle/build";
import type { CellId, Row } from "@engine/battle/types";
import type { Rng } from "@engine/rng";
import type { FormationState, GameState, TacticId, UnitState } from "./types";

/**
 * 기획서 10.2절 「편성 규칙」의 부대 배정. 첫 편성(T14)과 왕국 AI(T16)가 함께 쓴다.
 * 변형(같은 열 빈 칸으로 옮기기)과 대응 가중치는 T16에서 더한다.
 */

export const TACTIC_IDS: readonly TacticId[] = [
  "bulwark",
  "wedge",
  "wings",
  "obliqueLeft",
  "obliqueRight",
];

/** 출전 부대 수(구조 상수). */
const SORTIE = 11;

/** 좌우로 뒤집으면 다른 전술이 되는 것. 뒤집은 배치를 따로 후보로 둘 필요가 없다. */
export const MIRROR_TACTIC: Partial<Record<TacticId, TacticId>> = {
  obliqueLeft: "obliqueRight",
  obliqueRight: "obliqueLeft",
};

/**
 * 새로 들어온 부대(창설·매수·고용)를 본거지 편성의 예비대에 세운다(T176, 기획서 10장 「나머지가 예비대」).
 * 출전 칸이 비어 있으면 그 칸을 채울 부대이므로 편성 밖에 두고, 예비대가 차도 그렇다. state를 직접 바꾼다.
 */
export function joinReserves(state: GameState, unitId: string, content: Content): void {
  const { cells, reserves } = state.player.formation;
  const fielded = Object.values(cells).filter((id) => id !== undefined).length;
  if (fielded < SORTIE) return;
  if (reserves.length < content.balance.substitution.maxReserves) reserves.push(unitId);
}

function mirrorCell(cell: CellId): CellId {
  const lane = Number(cell.slice(1));
  return `${cell[0]}${8 - lane}` as CellId;
}

/** 배치를 좌우로 뒤집는다(레인 L → 8 - L). */
export function mirrorFormation(f: FormationState): FormationState {
  const cells: Partial<Record<CellId, string>> = {};
  for (const [cell, id] of Object.entries(f.cells) as [CellId, string][]) {
    cells[mirrorCell(cell)] = id;
  }
  return { cells, reserves: [...f.reserves] };
}

const ALL_CELLS: readonly CellId[] = (["F", "M", "B"] as const).flatMap((row) =>
  ([1, 2, 3, 4, 5, 6, 7] as const).map((lane) => `${row}${lane}` as CellId),
);

/** 빈 가중치 표(전술마다 0). */
export function zeroTactics(): Record<TacticId, number> {
  return Object.fromEntries(TACTIC_IDS.map((t) => [t, 0])) as Record<TacticId, number>;
}

/** 가중치로 전술 하나를 뽑는다. 가중치 합이 0이면 오류. */
export function pickTactic(weights: Record<TacticId, number>, rng: Rng): TacticId {
  const total = TACTIC_IDS.reduce((sum, t) => sum + weights[t], 0);
  if (!(total > 0)) {
    throw new Error("tactic weights sum to zero");
  }
  let roll = rng.next() * total;
  for (const t of TACTIC_IDS) {
    roll -= weights[t];
    if (roll < 0) {
      return t;
    }
  }
  return TACTIC_IDS[TACTIC_IDS.length - 1]!;
}

/** 배정이 읽는 것만. 배치 화면의 요약(DeployUnit)으로도 셈할 수 있게 한다. */
export type PlacedUnit = Pick<UnitState, "id" | "troop" | "cohesion" | "aptitudeBonus"> & {
  generalId?: string | undefined;
};

function cellRow(cell: CellId): Row {
  return cell[0] as Row;
}

function cellLane(cell: CellId): number {
  return Number(cell[1]);
}

export function unitAptitude(unit: PlacedUnit, cell: CellId, content: Content): number {
  const troop = content.troops.find((t) => t.id === unit.troop);
  if (troop === undefined) {
    throw new Error(`unknown troop ${unit.troop}`);
  }
  const base = aptStep(
    troop.natural,
    cellRow(cell),
    cellLane(cell),
    content.balance.grid.hybridLanes,
  );
  return base + (unit.aptitudeBonus[cell] ?? 0);
}

/** 그 전술로 세우면 본래 자리가 아닌 칸에 서는 부대 수(T174). 본래 자리는 그 부대의 적성이 가장 높은 칸들이다. */
export function outOfPlace(
  units: readonly PlacedUnit[],
  tactic: TacticId,
  content: Content,
): number {
  const byId = new Map(units.map((u) => [u.id, u]));
  const { cells } = assignFormation(units, tactic, content, { allowShort: true });
  return (Object.entries(cells) as [CellId, string][]).filter(([cell, id]) => {
    const unit = byId.get(id)!;
    const natural = Math.max(...ALL_CELLS.map((c) => unitAptitude(unit, c, content)));
    return unitAptitude(unit, cell, content) < natural;
  }).length;
}

const ROW_ORDER: Record<Row, number> = { F: 0, M: 1, B: 2 };
const CENTER_LANE = 4;

/** 전열 먼저, 같은 열이면 가운데 레인에 가까운 칸 먼저. */
function frontCenterOrder(a: CellId, b: CellId): number {
  const byRow = ROW_ORDER[cellRow(a)] - ROW_ORDER[cellRow(b)];
  if (byRow !== 0) {
    return byRow;
  }
  return Math.abs(cellLane(a) - CENTER_LANE) - Math.abs(cellLane(b) - CENTER_LANE);
}

/**
 * 좋은 부대부터 넣을 칸의 차례(기획서 10.2절, Q-039). 전열·중열·후열 순이고, 열마다 가운데 레인부터 바깥으로 간다.
 * 거리가 같은 좌우 짝은 짝마다 먼저 채우는 쪽을 바꿔, 나은 부대가 한쪽에 몰리지 않게 한다.
 */
export function fillOrder(cells: readonly CellId[]): CellId[] {
  const out = [...cells].sort((a, b) => frontCenterOrder(a, b) || cellLane(a) - cellLane(b));
  let leftFirst = true;
  for (let i = 0; i + 1 < out.length; i += 1) {
    if (frontCenterOrder(out[i]!, out[i + 1]!) !== 0) continue;
    if (!leftFirst) [out[i], out[i + 1]] = [out[i + 1]!, out[i]!];
    leftFirst = !leftFirst;
    i += 1;
  }
  return out;
}

/**
 * 전술의 11칸에 부대를 넣는다.
 * 1. 장군이 붙은 부대를 먼저, 그 부대의 적성이 가장 높은 칸들 중 전열 중앙에 가까운 칸에 둔다.
 * 2. 남은 칸은 fillOrder 순서대로, 그 칸 적성이 가장 높은 부대. 같으면 연대 높은 부대.
 * 3. 남은 부대 중 연대 높은 순으로 예비대(최대 maxReserves). 나머지는 주둔.
 * allowShort면 부대가 칸보다 적어도 된다(공성, 3단계 T31). 전술 순서의 앞 칸만 쓴다.
 */
export function assignFormation(
  units: readonly PlacedUnit[],
  tactic: TacticId,
  content: Content,
  opts: { allowShort?: boolean } = {},
): FormationState {
  const all = content.tactics[tactic].map((slot) => slot.cell as CellId);
  if (units.length < all.length && opts.allowShort !== true) {
    throw new Error(`need ${all.length} units, got ${units.length}`);
  }
  // 공성(3단계 T31): 부대가 11개가 안 되면 전술 순서의 뒤쪽 칸을 비운다(기획서 13.4.1).
  return assignCells(units, all.slice(0, units.length), content);
}

/** assignFormation의 배정을 정해진 칸에 한다. 부대는 칸보다 적지 않아야 한다. 추천 배치(T95)도 여기서 출발한다. */
export function assignCells(
  units: readonly PlacedUnit[],
  slots: readonly CellId[],
  content: Content,
): FormationState {
  const cells = fillOrder(slots);
  const free = new Set<CellId>(cells);
  const left = [...units];
  const placed: Partial<Record<CellId, string>> = {};

  const take = (unit: PlacedUnit, cell: CellId) => {
    placed[cell] = unit.id;
    free.delete(cell);
    left.splice(left.indexOf(unit), 1);
  };

  for (const unit of units.filter((u) => u.generalId !== undefined)) {
    if (free.size === 0) {
      break;
    }
    const options = [...free];
    const best = Math.max(...options.map((c) => unitAptitude(unit, c, content)));
    const cell = options
      .filter((c) => unitAptitude(unit, c, content) === best)
      .sort(frontCenterOrder)[0]!;
    take(unit, cell);
  }

  for (const cell of cells) {
    if (!free.has(cell)) {
      continue;
    }
    let chosen = left[0]!;
    let chosenApt = unitAptitude(chosen, cell, content);
    for (const unit of left.slice(1)) {
      const apt = unitAptitude(unit, cell, content);
      if (apt > chosenApt || (apt === chosenApt && unit.cohesion > chosen.cohesion)) {
        chosen = unit;
        chosenApt = apt;
      }
    }
    take(chosen, cell);
  }

  const reserves = [...left]
    .sort((a, b) => b.cohesion - a.cohesion)
    .slice(0, content.balance.substitution.maxReserves)
    .map((u) => u.id);

  return { cells: placed, reserves };
}

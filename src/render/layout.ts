import type { CellId, Row, Side } from "@engine/battle/types";

/** Logical canvas size (pixel art). Prefer integer display scale when it fits. */
export const LOGICAL_W = 640;
export const LOGICAL_H = 360;
/** Preferred desktop scale when the viewport allows it. */
export const DISPLAY_SCALE = 2;
export const DISPLAY_W = LOGICAL_W * DISPLAY_SCALE;
export const DISPLAY_H = LOGICAL_H * DISPLAY_SCALE;
/** Minimum on-screen cell hit size (CSS px). */
export const MIN_TOUCH_PX = 44;

export const TOP = 34;
export const LANE_H = 36;
export const MID_X = 320;
export const FIELD_BOTTOM = TOP + 7 * LANE_H;

/** Column center X for each side/row (sample battle-sample.html). */
const COL_X: Record<Side, Record<Row, number>> = {
  a: { F: MID_X - 62, M: MID_X - 152, B: MID_X - 242 },
  b: { F: MID_X + 62, M: MID_X + 152, B: MID_X + 242 },
};

/** Half-width of a cell hit box in logical pixels (≥22 so 2× ≥ 44). */
const CELL_HALF_W = 40;

const ROWS: readonly Row[] = ["F", "M", "B"];
const LANES = [1, 2, 3, 4, 5, 6, 7] as const;

export function parseCell(cell: CellId): { row: Row; lane: number } {
  const row = cell[0] as Row;
  const lane = Number(cell.slice(1));
  return { row, lane };
}

export function makeCell(row: Row, lane: number): CellId {
  return `${row}${lane as 1 | 2 | 3 | 4 | 5 | 6 | 7}` as CellId;
}

/** Foot anchor Y for a lane (sample laneY). */
export function laneFootY(lane: number): number {
  return TOP + (lane - 1) * LANE_H + LANE_H - 6;
}

/** Token foot position at cell center. */
export function cellAnchor(side: Side, cell: CellId): { x: number; y: number } {
  const { row, lane } = parseCell(cell);
  return { x: COL_X[side][row], y: laneFootY(lane) };
}

/** Axis-aligned hit box in logical coords. At DISPLAY_SCALE (2×) each side ≥ 44px. */
export function cellBounds(
  side: Side,
  cell: CellId,
): { x: number; y: number; w: number; h: number } {
  const { x, y } = cellAnchor(side, cell);
  return {
    x: x - CELL_HALF_W,
    y: y - LANE_H + 4,
    w: CELL_HALF_W * 2,
    h: LANE_H - 2,
  };
}

/**
 * Scale that fits the logical canvas into max CSS pixels.
 * Prefers the largest integer ≥1, but uses a fractional fit when that integer
 * would cover less than 75% of the available scale (tech design §9).
 */
export function fitDisplayScale(maxWidth: number, maxHeight: number): number {
  if (maxWidth <= 0 || maxHeight <= 0) {
    return 1;
  }
  const fit = Math.min(maxWidth / LOGICAL_W, maxHeight / LOGICAL_H);
  const integer = Math.floor(fit);
  if (integer >= 1) {
    if (integer / fit < 0.75) {
      return fit;
    }
    return integer;
  }
  return fit;
}

export function cellScreenSize(scale: number): { w: number; h: number } {
  return { w: CELL_HALF_W * 2 * scale, h: (LANE_H - 2) * scale };
}

export function meetsMinTouch(scale: number): boolean {
  const size = cellScreenSize(scale);
  return size.w >= MIN_TOUCH_PX && size.h >= MIN_TOUCH_PX;
}

export function allCells(): CellId[] {
  const out: CellId[] = [];
  for (const row of ROWS) {
    for (const lane of LANES) {
      out.push(makeCell(row, lane));
    }
  }
  return out;
}

export function hitTestCell(side: Side, logicalX: number, logicalY: number): CellId | null {
  let best: CellId | null = null;
  let bestDist = Infinity;
  for (const cell of allCells()) {
    const b = cellBounds(side, cell);
    if (logicalX >= b.x && logicalX < b.x + b.w && logicalY >= b.y && logicalY < b.y + b.h) {
      const a = cellAnchor(side, cell);
      const d = (logicalX - a.x) ** 2 + (logicalY - a.y) ** 2;
      if (d < bestDist) {
        bestDist = d;
        best = cell;
      }
    }
  }
  return best;
}

/** Prefer the side whose column region contains x; both sides checked near mid. */
export function hitTestAny(
  logicalX: number,
  logicalY: number,
): { side: Side; cell: CellId } | null {
  const prefer: Side = logicalX < MID_X ? "a" : "b";
  const other: Side = prefer === "a" ? "b" : "a";
  for (const side of [prefer, other] as const) {
    const cell = hitTestCell(side, logicalX, logicalY);
    if (cell !== null) {
      return { side, cell };
    }
  }
  return null;
}

export function neighborCell(cell: CellId, dx: number, dy: number): CellId | null {
  const { row, lane } = parseCell(cell);
  const rowIndex = ROWS.indexOf(row);
  const nextRow = ROWS[rowIndex + dx];
  const nextLane = lane + dy;
  if (nextRow === undefined || nextLane < 1 || nextLane > 7) {
    return null;
  }
  return makeCell(nextRow, nextLane);
}

/** For ally (a), screen-left is B→M→F toward center; arrow-right moves toward F. */
export function moveFocus(
  side: Side,
  cell: CellId,
  key: "ArrowLeft" | "ArrowRight" | "ArrowUp" | "ArrowDown",
): CellId | null {
  if (key === "ArrowUp") {
    return neighborCell(cell, 0, -1);
  }
  if (key === "ArrowDown") {
    return neighborCell(cell, 0, 1);
  }
  // Ally columns left→right are B,M,F (ROWS index down toward center).
  // Enemy columns left→right are F,M,B (ROWS index up toward back).
  if (key === "ArrowRight") {
    return neighborCell(cell, side === "a" ? -1 : 1, 0);
  }
  return neighborCell(cell, side === "a" ? 1 : -1, 0);
}

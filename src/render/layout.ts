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

/** 전장 한 장의 크기와 칸의 자리(논리 픽셀). */
export interface BoardLayout {
  id: "wide" | "tall";
  w: number;
  h: number;
  laneH: number;
  midX: number;
  /** 가운데 줄에서 각 열의 가운데까지. */
  col: Record<Row, number>;
  /** Half-width of a cell hit box. */
  halfW: number;
}

/** 전투와 넓은 화면의 전장(sample battle-sample.html). 2배에서 칸의 두 변이 44px를 넘는다. */
export const WIDE: BoardLayout = {
  id: "wide",
  w: LOGICAL_W,
  h: LOGICAL_H,
  laneH: LANE_H,
  midX: MID_X,
  col: { F: 62, M: 152, B: 242 },
  halfW: 40,
};

/**
 * 휴대폰 세로 화면의 전장(배치 T165, 전투 T166). 열 사이를 좁히고 줄을 높여, 폭 360px에서 1배로 그려도
 * 칸이 58×44px다. 칸의 뜻과 순서는 넓은 전장과 같다.
 */
export const TALL: BoardLayout = {
  id: "tall",
  w: 360,
  h: 362,
  laneH: 46,
  midX: 180,
  col: { F: 32, M: 90, B: 148 },
  halfW: 29,
};

/** 이보다 넓은 자리에는 넓은 전장을 쓴다. campaign.css의 세로 화면 조건과 같은 폭이다. */
const TALL_MAX_W = 600;

/** 자리의 폭에 맞는 전장. 폭만 보므로 서랍을 여닫아 높이가 바뀌어도 칸의 짜임은 그대로다. */
export function pickLayout(maxWidth: number): BoardLayout {
  return maxWidth > 0 && maxWidth <= TALL_MAX_W ? TALL : WIDE;
}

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
export function laneFootY(lane: number, layout: BoardLayout = WIDE): number {
  return TOP + lane * layout.laneH - 6;
}

/** 레인이 끝나는 곳. 이 아래에는 부대가 서지 않는다. */
export function fieldBottom(layout: BoardLayout = WIDE): number {
  return TOP + 7 * layout.laneH;
}

/** Token foot position at cell center. */
export function cellAnchor(
  side: Side,
  cell: CellId,
  layout: BoardLayout = WIDE,
): { x: number; y: number } {
  const { row, lane } = parseCell(cell);
  const dx = layout.col[row];
  return { x: layout.midX + (side === "a" ? -dx : dx), y: laneFootY(lane, layout) };
}

/** Axis-aligned hit box in logical coords. At DISPLAY_SCALE (2×) each side ≥ 44px. */
export function cellBounds(
  side: Side,
  cell: CellId,
  layout: BoardLayout = WIDE,
): { x: number; y: number; w: number; h: number } {
  const { x, y } = cellAnchor(side, cell, layout);
  return {
    x: x - layout.halfW,
    y: y - layout.laneH + 4,
    w: layout.halfW * 2,
    h: layout.laneH - 2,
  };
}

/**
 * Scale that fits the logical canvas into max CSS pixels.
 * Prefers the largest integer ≥1, but uses a fractional fit when that integer
 * would cover less than 75% of the available scale (tech design §9).
 */
export function fitDisplayScale(
  maxWidth: number,
  maxHeight: number,
  layout: Pick<BoardLayout, "w" | "h"> = WIDE,
): number {
  if (maxWidth <= 0 || maxHeight <= 0) {
    return 1;
  }
  const fit = Math.min(maxWidth / layout.w, maxHeight / layout.h);
  const integer = Math.floor(fit);
  if (integer >= 1) {
    if (integer / fit < 0.75) {
      return fit;
    }
    return integer;
  }
  return fit;
}

export function cellScreenSize(
  scale: number,
  layout: BoardLayout = WIDE,
): { w: number; h: number } {
  return { w: layout.halfW * 2 * scale, h: (layout.laneH - 2) * scale };
}

export function meetsMinTouch(scale: number, layout: BoardLayout = WIDE): boolean {
  const size = cellScreenSize(scale, layout);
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

export function hitTestCell(
  side: Side,
  logicalX: number,
  logicalY: number,
  layout: BoardLayout = WIDE,
): CellId | null {
  let best: CellId | null = null;
  let bestDist = Infinity;
  for (const cell of allCells()) {
    const b = cellBounds(side, cell, layout);
    if (logicalX >= b.x && logicalX < b.x + b.w && logicalY >= b.y && logicalY < b.y + b.h) {
      const a = cellAnchor(side, cell, layout);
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
  layout: BoardLayout = WIDE,
): { side: Side; cell: CellId } | null {
  const prefer: Side = logicalX < layout.midX ? "a" : "b";
  const other: Side = prefer === "a" ? "b" : "a";
  for (const side of [prefer, other] as const) {
    const cell = hitTestCell(side, logicalX, logicalY, layout);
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

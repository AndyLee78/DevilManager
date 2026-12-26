import type { Graphics } from "pixi.js";
import type { Side, TroopId } from "@engine/battle/types";
import { FLAG_SIDE, PAL_BASE, SIDE_PALETTE, TROOP_COLORS } from "@render/palette";
import { squadCount, squadStep } from "@render/sprites";

/** 소속색 한 쌍 [밝음, 그림자]. */
export type Coat = readonly [string, string];

/** 섞인 군대의 소속색: 나라 → 색. */
export type Coats = Readonly<Record<string, Coat>>;

/** 그 부대가 입는 색. 나라의 색이 있으면 그것, 없으면 군대의 색. */
export function coatOf(
  origin: string | undefined,
  coats: Coats | undefined,
  army: Coat | undefined,
): Coat | undefined {
  return (origin === undefined ? undefined : coats?.[origin]) ?? army;
}

export interface FlagRect {
  x: number;
  y: number;
  w: number;
  h: number;
  color: string;
}

/** 깃발 천의 너비와 높이. 맨 아랫줄은 병종 색이다. */
const CLOTH_W = 7;
const CLOTH_H = 5;
const TOP_Y = -30;

/** 장군 부대의 문장: 뾰족한 관. 결투 자리의 둥근 표시와 모양이 다르다. 천 왼쪽 위에서의 자리. */
export const CREST = ["#.#.#", "#####"] as const;

/**
 * 부대 뒤의 깃발(기획서 24.1.2절). 발밑 가운데가 (0, 0)이다. 배치 화면과 전투 화면이 함께 쓴다.
 * general은 보는 사람이 장군 부대임을 알 때만 true로 넘긴다.
 */
export function flagRects(
  side: Side,
  troop: TroopId,
  options: { general: boolean; coat?: Coat },
): FlagRect[] {
  const dir = side === "a" ? 1 : -1;
  const pole = Math.round((-dir * ((squadCount(troop) - 1) * squadStep(troop))) / 2 - dir * 10);
  const x = dir > 0 ? pole + 1 : pole - CLOTH_W;
  const troopColor = (TROOP_COLORS[troop] ?? TROOP_COLORS.shield!)[0];
  // 문장을 단 깃발은 천을 그림자 색으로 깐다. 밝은 소속색에서도 금색이 읽힌다.
  const [bright, dark] = options.coat ?? [FLAG_SIDE[side], SIDE_PALETTE[side].H];
  const cloth = options.general ? dark : bright;
  const rects: FlagRect[] = [
    { x: pole, y: TOP_Y, w: 1, h: 22, color: PAL_BASE.B },
    {
      x: dir > 0 ? x : x - 1,
      y: TOP_Y - 1,
      w: CLOTH_W + 1,
      h: CLOTH_H + 2,
      color: PAL_BASE.k,
    },
    { x, y: TOP_Y, w: CLOTH_W, h: CLOTH_H, color: cloth },
    { x, y: TOP_Y + CLOTH_H - 1, w: CLOTH_W, h: 1, color: troopColor },
  ];
  if (options.general) {
    CREST.forEach((row, j) => {
      [...row].forEach((ch, i) => {
        if (ch === "#") {
          rects.push({ x: x + 1 + i, y: TOP_Y + 1 + j, w: 1, h: 1, color: PAL_BASE.g });
        }
      });
    });
  }
  return rects;
}

export function drawFlag(g: Graphics, rects: readonly FlagRect[]): void {
  for (const r of rects) g.rect(r.x, r.y, r.w, r.h).fill(r.color);
}

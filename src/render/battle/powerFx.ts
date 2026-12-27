import { cellBounds, LANE_H, laneFootY, LOGICAL_W, makeCell, MID_X } from "@render/layout";
import { PAL_BASE, POWER_FX } from "@render/palette";
import type { Standing } from "./light/glows";
import type { TimelineCue } from "./timeline";

/**
 * 권능의 픽셀 효과(T122). 네 권능은 색과 모양이 모두 다르다.
 * - 공포의 외침: 레인을 훑는 꺾쇠와 적 머리 위의 아래 화살표
 * - 핏빛 계약: 모여드는 핏방울
 * - 그림자 장막: 적 후열을 덮는 어둠과 빗금
 * - 군림: 발밑에서 오르는 빛줄기와 위 화살표
 * 순수 함수다. 자리는 전장의 논리 픽셀이고, calm이면 움직이지 않고 떴다가 사라지기만 한다.
 */

export type PowerCue = Extract<TimelineCue, { kind: "power" }>;

export interface FxRect {
  x: number;
  y: number;
  w: number;
  h: number;
  color: string;
  alpha: number;
}

/** 나타나고 사라지는 시간(ms). */
const FADE_MS = 220;
/** 화살표의 줄마다의 너비. 위 화살표는 거꾸로다. */
const ARROW = [9, 7, 5, 3, 1] as const;
/** 핏방울의 모양. */
const DROP = [1, 3, 5, 5, 3] as const;
const SMALL_DROP = [1, 3, 3] as const;
/** 부대의 머리 위. */
const HEAD = 42;
const HATCH = 8;

function rows(
  x: number,
  y: number,
  widths: readonly number[],
  color: string,
  alpha: number,
): FxRect[] {
  return widths.flatMap((w, i) => {
    const at = { x: Math.round(x) - (w - 1) / 2, y: Math.round(y) + i, h: 1, alpha };
    return [
      { ...at, x: at.x - 1, w: w + 2, color: PAL_BASE.k },
      { ...at, w, color },
    ];
  });
}

export function powerRects(
  cue: PowerCue,
  local: number,
  where: (unitId: string) => Standing | undefined,
  calm: boolean,
): FxRect[] {
  if (local < 0 || local >= cue.dur) return [];
  const u = local / cue.dur;
  const alpha = Math.min(1, local / FADE_MS, (cue.dur - local) / FADE_MS);
  const units = cue.units.map(where).filter((at) => at !== undefined);
  const color = POWER_FX[cue.power];
  const out: FxRect[] = [];
  switch (cue.power) {
    case "dreadCry": {
      const dir = cue.side === "a" ? 1 : -1;
      for (const lane of cue.lanes) {
        const mid = laneFootY(lane) - 13;
        out.push({
          x: dir > 0 ? MID_X : 0,
          y: laneFootY(lane) - LANE_H + 6,
          w: LOGICAL_W - MID_X,
          h: LANE_H,
          color,
          alpha: alpha * 0.16,
        });
        for (let k = 0; k < 4; k += 1) {
          const run = calm ? (k + 0.5) / 4 : (u * 1.5 + k / 4) % 1;
          const x = MID_X + dir * (16 + run * 260);
          for (let i = -8; i <= 8; i += 2) {
            out.push({
              x: Math.round(x - dir * Math.abs(i)),
              y: mid + i,
              w: 5,
              h: 2,
              color,
              alpha: alpha * 0.9,
            });
          }
        }
      }
      for (const at of units) out.push(...rows(at.x, at.y - HEAD, ARROW, color, alpha));
      break;
    }
    case "bloodPact":
      for (const at of units) {
        const r = calm ? 24 : 26 * (1 - u) + 12;
        for (let k = 0; k < 6; k += 1) {
          const a = (k / 6) * Math.PI * 2 + (calm ? 0 : u * 3);
          const x = at.x + Math.cos(a) * r;
          out.push(...rows(x, at.y - 16 + Math.sin(a) * r * 0.6, SMALL_DROP, color, alpha));
        }
        // 체력 숫자가 오르는 자리를 비켜 옆에 둔다.
        out.push(...rows(at.x - 16, at.y - HEAD + 4, DROP, color, alpha));
      }
      break;
    case "shadowVeil": {
      const side = cue.side === "a" ? "b" : "a";
      const drift = calm ? 0 : Math.floor(local / 90) % HATCH;
      for (const lane of cue.lanes) {
        const b = cellBounds(side, makeCell("B", lane));
        const y = laneFootY(lane) - LANE_H + 6;
        out.push({ x: b.x, y, w: b.w, h: LANE_H, color: POWER_FX.veil, alpha: alpha * 0.55 });
        for (let i = 0; i < b.w / HATCH; i += 1) {
          for (let j = 0; j < LANE_H; j += 3) {
            out.push({
              x: b.x + ((i * HATCH + j + drift) % b.w),
              y: y + j,
              w: 2,
              h: 1,
              color,
              alpha: alpha * 0.55,
            });
          }
        }
      }
      break;
    }
    case "dominion":
      for (const at of units) {
        const grow = calm ? 1 : Math.min(1, u * 2.5);
        for (const dx of [-14, -5, 5, 14]) {
          const h = Math.round((Math.abs(dx) === 5 ? 30 : 20) * grow);
          out.push({
            x: at.x + dx,
            y: at.y - h,
            w: 1,
            h,
            color,
            alpha: alpha * 0.7,
          });
        }
        out.push(...rows(at.x, at.y - HEAD, [...ARROW].reverse(), color, alpha));
      }
      break;
  }
  return out;
}

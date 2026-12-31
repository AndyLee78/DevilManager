import { cellBounds, laneFootY, makeCell, WIDE, type BoardLayout } from "@render/layout";
import { PAL_BASE, POWER_FX } from "@render/palette";
import type { Standing } from "./light/glows";
import type { TimelineCue } from "./timeline";

/**
 * 권능의 픽셀 효과(T122). 권능은 색과 모양이 모두 다르다.
 * - 공포의 외침: 레인을 훑는 꺾쇠와 적 머리 위의 아래 화살표
 * - 핏빛 계약: 모여드는 핏방울
 * - 그림자 장막: 적 후열을 덮는 어둠과 빗금
 * - 군림: 발밑에서 오르는 빛줄기와 위 화살표
 * - 불비(T126): 아군 후열에서 적 쪽으로 쏟아지는 불똥
 * - 철벽: 아군 전열 앞에 쌓이는 벽돌
 * - 질풍: 아군 전열을 지나 적에게 부는 바람줄
 * 기만은 결투 전에 들어 결투 장면(DuelPainter)이 그린다.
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
  layout: BoardLayout = WIDE,
): FxRect[] {
  if (local < 0 || local >= cue.dur) return [];
  const u = local / cue.dur;
  const alpha = Math.min(1, local / FADE_MS, (cue.dur - local) / FADE_MS);
  const units = cue.units.map(where).filter((at) => at !== undefined);
  const color = POWER_FX[cue.power];
  const out: FxRect[] = [];
  const { laneH, midX } = layout;
  // 가로지르는 효과가 나아가는 거리. 좁은 전장에서는 그만큼 짧다.
  const reach = midX / WIDE.midX;
  switch (cue.power) {
    case "dreadCry": {
      const dir = cue.side === "a" ? 1 : -1;
      for (const lane of cue.lanes) {
        const mid = laneFootY(lane, layout) - 13;
        out.push({
          x: dir > 0 ? midX : 0,
          y: laneFootY(lane, layout) - laneH + 6,
          w: layout.w - midX,
          h: laneH,
          color,
          alpha: alpha * 0.16,
        });
        for (let k = 0; k < 4; k += 1) {
          const run = calm ? (k + 0.5) / 4 : (u * 1.5 + k / 4) % 1;
          const x = midX + dir * (16 + run * 260 * reach);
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
        const b = cellBounds(side, makeCell("B", lane), layout);
        const y = laneFootY(lane, layout) - laneH + 6;
        out.push({ x: b.x, y, w: b.w, h: laneH, color: POWER_FX.veil, alpha: alpha * 0.55 });
        for (let i = 0; i < b.w / HATCH; i += 1) {
          for (let j = 0; j < laneH; j += 3) {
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
    case "fireRain":
      for (const lane of cue.lanes) {
        const b = cellBounds(cue.side, makeCell("B", lane), layout);
        const dir = cue.side === "a" ? 1 : -1;
        const foot = laneFootY(lane, layout);
        out.push({ x: b.x, y: foot - laneH + 6, w: b.w, h: laneH, color, alpha: alpha * 0.18 });
        // 발밑에서 이는 불꽃.
        for (let i = 0; i < 7; i += 1) {
          const h = 5 + ((i * 5 + (calm ? 0 : Math.floor(local / 80) * 3)) % 9);
          const x = b.x + 3 + Math.round((i * (b.w - 9)) / 6);
          out.push({ x, y: foot - h, w: 3, h, color, alpha: alpha * 0.85 });
          out.push({ x: x + 1, y: foot - 3, w: 1, h: 3, color: POWER_FX.dominion, alpha });
        }
        // 적 쪽으로 쏟아지는 불똥. 앞이 밝고 꼬리가 뒤로 끌린다.
        for (let k = 0; k < 9; k += 1) {
          const run = calm ? (k + 0.5) / 9 : (local / 900 + k / 9) % 1;
          const x = b.x + b.w / 2 + dir * (18 + run * 300 * reach);
          const y = foot - 6 - Math.sin(run * Math.PI) * 20 - (k % 3) * 2;
          for (let j = 0; j < 4; j += 1) {
            out.push({
              x: Math.round(x - dir * j * 4),
              y: Math.round(y - (run < 0.5 ? -j : j) * 1.5),
              w: 4 - j,
              h: j === 0 ? 3 : 2,
              color: j === 0 ? POWER_FX.dominion : color,
              alpha: alpha * (1 - j * 0.2),
            });
          }
        }
      }
      break;
    case "ironWall":
      for (const lane of cue.lanes) {
        const b = cellBounds(cue.side, makeCell("F", lane), layout);
        const foot = laneFootY(lane, layout);
        const [w, h] = [6, 5];
        const x0 = cue.side === "a" ? b.x + b.w - w * 2 : b.x;
        const up = calm ? 6 : Math.min(6, Math.ceil(local / 60));
        for (let row = 0; row < up; row += 1) {
          for (let col = 0; col < 2; col += 1) {
            // 한 줄 걸러 반 칸씩 어긋나게 쌓는다.
            const x = x0 + col * w + (row % 2 === 0 ? 0 : cue.side === "a" ? -3 : 3);
            const y = foot - (row + 1) * h;
            out.push({ x, y, w, h, color: PAL_BASE.k, alpha: alpha * 0.9 });
            out.push({ x, y, w: w - 1, h: h - 1, color, alpha: alpha * 0.9 });
          }
        }
      }
      break;
    case "gale":
      for (const lane of cue.lanes) {
        const b = cellBounds(cue.side, makeCell("F", lane), layout);
        const dir = cue.side === "a" ? 1 : -1;
        const foot = laneFootY(lane, layout);
        for (let k = 0; k < 6; k += 1) {
          const run = calm ? (k + 0.5) / 6 : (local / 520 + k / 6) % 1;
          const x = b.x + b.w / 2 + dir * (run * 190 - 50) * reach;
          const long = 26 + (k % 3) * 10;
          const y = foot - 4 - ((k * 11) % 26);
          out.push({
            x: Math.round(dir > 0 ? x - long : x),
            y,
            w: long,
            h: 1,
            color,
            alpha: alpha * 0.9,
          });
          // 줄 끝이 위로 말린다.
          out.push({ x: Math.round(x), y: y - 2, w: 1, h: 3, color, alpha: alpha * 0.9 });
          out.push({
            x: Math.round(x) - (dir > 0 ? 3 : 0),
            y: y - 3,
            w: 4,
            h: 1,
            color,
            alpha: alpha * 0.9,
          });
        }
      }
      break;
    case "deception":
      break;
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

import type { ProjectileStyle } from "./timeline";

/** 전투 효과의 양(기획서 24.1.1절)과 막대(24.1.2절). 2026-12-21 T89에서 안을 보고 정했다. */

export interface Point {
  x: number;
  y: number;
}

/** 화살 꼬리의 점 수와, 점 사이의 간격(날아가는 길에 대한 비율). */
export const TRAIL_DOTS = 5;
const TRAIL_GAP = 0.03;
/** 꼬리가 한 점마다 흐려지는 정도. */
const TRAIL_FADE = 0.16;

/** 사기가 이 비율 이하인 부대만 사기 막대를 보인다. */
const MORALE_BAR_AT = 0.5;

/** 진행률 u(0..1)에서 화살의 자리. facing은 쏘는 쪽이 보는 방향(a는 1, b는 -1). */
export function projectileAt(
  from: Point,
  to: Point,
  style: ProjectileStyle,
  facing: 1 | -1,
  u: number,
): Point {
  const wave = Math.sin(u * Math.PI);
  let x = from.x + (to.x - from.x) * u;
  let y = from.y + (to.y - from.y) * u;
  if (style === "arc") {
    y -= wave * 26;
  } else if (style === "bypass") {
    x += wave * 18 * facing;
    y -= wave * 10;
  }
  return { x, y };
}

/** 화살 머리와 꼬리의 진행률과 진하기. 꼬리 끝부터 머리 순서라 머리가 맨 위에 그려진다. */
export function trailSteps(u: number): { u: number; alpha: number; head: boolean }[] {
  const steps = [];
  for (let k = TRAIL_DOTS; k >= 0; k--) {
    const at = u - k * TRAIL_GAP;
    if (at >= 0) steps.push({ u: at, alpha: 1 - k * TRAIL_FADE, head: k === 0 });
  }
  return steps;
}

/** 무너질 위험이 있는 부대만 사기 막대를 보인다. */
export function showsMoraleBar(ratio: number): boolean {
  return ratio <= MORALE_BAR_AT;
}

/** 부대 위에 뜨는 피해와 치유. 엔진의 값은 소수라 반올림해 보인다. */
export function amountLabel(kind: "damageNum" | "healNum", amount: number): string {
  const n = String(Math.round(amount));
  return kind === "healNum" ? `+${n}` : n;
}

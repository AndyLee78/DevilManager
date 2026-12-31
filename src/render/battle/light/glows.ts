import { backdropPoint, type BackdropId } from "@render/art/backdrop";
import { noise } from "@render/duel/gfx";
import { LOGICAL_W, WIDE, type BoardLayout } from "@render/layout";
import { BATTLE_LIGHT, POWER_FX, STRIKE_LIGHT } from "@render/palette";
import { projectileAt, type Point } from "../effects";
import type { TimelineCue } from "../timeline";

/**
 * 일반 전투의 빛(T96)이 언제 어디에 얼마나 서는지. 순수 함수다.
 * 시간표에 이미 있는 장면만 읽으므로, 일시정지하면 싸움의 빛도 그대로 멈춘다.
 * 자리와 크기는 전장의 논리 픽셀이다.
 */
export interface Glow {
  x: number;
  y: number;
  r: number;
  color: string;
  alpha: number;
  /** 세로 비율. 땅에 비친 빛은 납작하다. */
  squash: number;
  /** ground는 부대 아래, air는 부대 위. */
  layer: "ground" | "air";
}

/** 맞은 자리의 땅이 밝았다가 식는 시간(ms). */
const POOL_MS = 500;
/** 부딪히는 순간의 불빛(ms). 0.1초를 넘지 않는다(기획서 24.1.3절). */
const POP_MS = 100;
/** 번쩍임을 줄일 때 남기는 몫. */
const CALM = 0.4;

export interface Standing extends Point {
  side: "a" | "b";
}

export function strikeGlows(
  cues: readonly TimelineCue[],
  timeMs: number,
  where: (unitId: string) => Standing | undefined,
  calm: boolean,
): Glow[] {
  const out: Glow[] = [];
  const k = calm ? CALM : 1;
  for (const c of cues) {
    const age = timeMs - c.at;
    if (age < 0) continue;
    if (c.kind === "damageNum" || c.kind === "healNum") {
      if (age >= POOL_MS) continue;
      const at = where(c.unitId);
      if (at === undefined) continue;
      const heal = c.kind === "healNum";
      const crit = c.kind === "damageNum" && c.crit;
      const fade = (1 - age / POOL_MS) ** 2;
      out.push({
        x: at.x,
        y: at.y - 3,
        r: crit ? 95 : 58,
        color: heal ? STRIKE_LIGHT.heal : crit ? STRIKE_LIGHT.crit : STRIKE_LIGHT.hit,
        alpha: (crit ? 0.55 : 0.4) * fade * k,
        squash: 0.5,
        layer: "ground",
      });
      // 번쩍임을 줄이면 땅에 비친 빛만 남긴다.
      if (!heal && !calm && age < POP_MS) {
        out.push({
          x: at.x + (at.side === "a" ? 5 : -5),
          y: at.y - 12,
          r: crit ? 28 : 16,
          color: STRIKE_LIGHT.spark,
          alpha: 0.5 * (1 - age / POP_MS),
          squash: 1,
          layer: "air",
        });
      }
    } else if (c.kind === "power" && c.power !== "shadowVeil" && age < c.dur) {
      // 천천히 밝았다가 식는다. 깜박이지 않는다.
      const swell = Math.sin((age / c.dur) * Math.PI);
      for (const id of c.units) {
        const at = where(id);
        if (at === undefined) continue;
        out.push({
          x: at.x,
          y: at.y - 3,
          r: 60,
          color: POWER_FX[c.power],
          alpha: 0.45 * swell * k,
          squash: 0.5,
          layer: "ground",
        });
      }
    } else if (c.kind === "projectile" && age < c.dur) {
      const src = where(c.src);
      const dst = where(c.dst);
      if (src === undefined || dst === undefined) continue;
      const at = projectileAt(
        { x: src.x, y: src.y - 14 },
        { x: dst.x, y: dst.y - 10 },
        c.style,
        src.side === "a" ? 1 : -1,
        age / c.dur,
      );
      out.push({
        ...at,
        r: c.crit ? 12 : 8,
        color: STRIKE_LIGHT.shot,
        alpha: calm ? 0.4 : 0.75,
        squash: 1,
        layer: "air",
      });
    }
  }
  return out;
}

const SIEGE_LAMPS = [
  { x: 97, y: 30, r: 46 },
  { x: 153, y: 30, r: 46 },
  { x: 247, y: 30, r: 46 },
  { x: 616, y: 114, r: 80 },
  { x: 616, y: 198, r: 80 },
];

/** 배경 그림에 있는 불의 자리(backdrop.ts). r은 둘레를 비추는 넓이. */
export const LAMPS: Record<BackdropId, readonly { x: number; y: number; r: number }[]> = {
  field: [],
  dungeon: [80, 240, 400, 560].map((x) => ({ x, y: 14, r: 130 })),
  siege: SIEGE_LAMPS,
  defense: SIEGE_LAMPS.map((l) => ({ ...l, x: LOGICAL_W - 1 - l.x })),
};

/** 횃불과 모닥불. 싸움과 상관없이 늘 일렁인다. 번쩍임을 줄이면 일렁이지 않는다. */
export function lampGlows(
  place: BackdropId,
  now: number,
  calm: boolean,
  layout: BoardLayout = WIDE,
): Glow[] {
  const t = now / 1000;
  return LAMPS[place].flatMap(({ x: wideX, y: wideY, r }): Glow[] => {
    const { x, y } = backdropPoint(place, layout, wideX, wideY);
    // 세로 전장이 잘라 낸 불은 빛이 닿을 때만 남는다.
    if (x < -r || x > layout.w + r) return [];
    const flicker = calm ? 0.8 : 0.8 + 0.14 * Math.sin(t * 9 + x) * Math.sin(t * 5.3 + y + x * 2);
    return [
      {
        x,
        y: y + r * 0.22,
        r,
        color: BATTLE_LIGHT[place].lamp,
        alpha: 0.42 * flicker,
        squash: 0.7,
        layer: "ground",
      },
      { x, y, r: 12, color: STRIKE_LIGHT.flame, alpha: 0.7 * flicker, squash: 1, layer: "air" },
    ];
  });
}

const EMBERS = 26;
/** 불티 하나가 화면을 한 번 오르는 가장 긴 시간(ms). */
const RISE_MS = 9000;

/** 떠다니는 불티. 꾸밈일 뿐이라 번쩍임을 줄이면 없다. */
export function emberGlows(
  place: BackdropId,
  now: number,
  calm: boolean,
  { w, h }: BoardLayout = WIDE,
): Glow[] {
  if (calm) return [];
  const colors = BATTLE_LIGHT[place].ember;
  return Array.from({ length: EMBERS }, (_, i): Glow => {
    const u = ((now / RISE_MS) * (1 + (i % 3) * 0.5) + noise(i * 7)) % 1;
    const x = noise(i) * w + Math.sin(u * Math.PI * 4 + i) * 12 + u * 30;
    return {
      x: x % w,
      y: h - u * (h + 10) * (0.6 + 0.4 * noise(i * 5)),
      r: 1.5 + 1.5 * noise(i * 9),
      color: colors[i % 3 === 0 ? 1 : 0],
      alpha: 0.6 * Math.sin(u * Math.PI),
      squash: 1,
      layer: "air",
    };
  });
}

import { createRng } from "@engine/rng";
import { COUPLE_PAL } from "@render/palette";
import { Raster, dither } from "./raster";

/**
 * 부부의 시간 장면(T103): 달빛이 드는 창 앞에서 옷을 입은 두 그림자가 다가가 껴안고, 촛불이 꺼지고 커튼이 닫힌다.
 * 껴안는 데까지만 그린다(기획서 16장, 24.2절). 배우자가 누구든 같은 그림이다.
 */

export const COUPLE_W = 320;
export const COUPLE_H = 180;

/** 장면의 때(ms). */
export const COUPLE_TIMES = {
  walk: [300, 1700],
  embrace: [1600, 2500],
  candleOut: 2900,
  curtain: [3100, 3900],
  end: 4000,
} as const;

/** 한 그림이 머무는 시간(ms). 도트 그림답게 끊어 움직인다. */
export const COUPLE_STEP_MS = 80;

export interface CouplePose {
  /** 0 떨어져 섬, 1 마주 섬. */
  near: number;
  /** 0 팔을 내림, 1 껴안음. */
  embrace: number;
  candle: boolean;
  /** 0 열림, 1 닫힘. */
  curtain: number;
}

/** 움직임을 줄일 때 보이는 한 장: 껴안은 모습. */
export const COUPLE_STILL: CouplePose = { near: 1, embrace: 1, candle: true, curtain: 0 };

function ease(t: number, [from, to]: readonly [number, number]): number {
  const x = Math.min(1, Math.max(0, (t - from) / (to - from)));
  return x * x * (3 - 2 * x);
}

export function couplePose(ms: number): CouplePose {
  return {
    near: ease(ms, COUPLE_TIMES.walk),
    embrace: ease(ms, COUPLE_TIMES.embrace),
    candle: ms < COUPLE_TIMES.candleOut,
    curtain: ease(ms, COUPLE_TIMES.curtain),
  };
}

const WIN = { x0: 96, x1: 224, top: 10, bottom: 130 } as const;
const FLOOR_Y = 138;
const FOOT_Y = 160;
const CANDLE = { x: 60, y: 96 } as const;
const MOON = { x: 160, y: 40, r: 15 } as const;

/** 위가 둥근 창 안인가. */
function inWindow(x: number, y: number): boolean {
  if (x < WIN.x0 || x >= WIN.x1 || y >= WIN.bottom) return false;
  const half = (WIN.x1 - WIN.x0) / 2;
  const dx = (x + 0.5 - (WIN.x0 + half)) / half;
  return y >= WIN.top + 34 * (1 - Math.sqrt(Math.max(0, 1 - dx * dx)));
}

/** 방과 창. 촛불이 켜져 있으면 왼쪽 벽이 따뜻하다. */
export function coupleRoom(candle: boolean): Raster {
  const P = COUPLE_PAL;
  const r = new Raster(COUPLE_W, COUPLE_H);
  for (let y = 0; y < COUPLE_H; y++) {
    for (let x = 0; x < COUPLE_W; x++) {
      if (y >= FLOOR_Y) {
        // 창에서 바닥으로 퍼지는 달빛. 창살 자리는 어둡다.
        const spread = 1 + (y - FLOOR_Y) / 60;
        const u = (x - 160) / spread + 160;
        const lit = u > WIN.x0 + 4 && u < WIN.x1 - 4 && Math.abs(Math.abs(u - 160) - 21) > 2;
        r.set(x, y, lit ? dither(x, y, 0.75 - (y - FLOOR_Y) / 70, P.floor, P.beam) : P.floor);
        continue;
      }
      r.set(x, y, dither(x, y, 0.35 - y / 500, P.wall, P.wallDark));
    }
  }
  if (candle) {
    for (let y = CANDLE.y - 46; y < CANDLE.y + 46; y++) {
      for (let x = CANDLE.x - 46; x < CANDLE.x + 46; x++) {
        const d = Math.hypot(x - CANDLE.x, y - CANDLE.y) / 46;
        if (d < 1 && y < FLOOR_Y && dither(x, y, (1 - d) * 0.8, "", P.glow) !== "") {
          r.set(x, y, P.glow);
        }
      }
    }
  }
  r.rect(0, FLOOR_Y, COUPLE_W, 1, P.wallDark);

  // 창틀, 하늘, 달, 먼 성벽
  for (let y = 0; y < WIN.bottom + 4; y++) {
    for (let x = WIN.x0 - 4; x < WIN.x1 + 4; x++) {
      const near = [-4, 0, 4].some((dx) => [-4, 0, 4].some((dy) => inWindow(x + dx, y + dy)));
      if (near) r.set(x, y, P.frame);
    }
  }
  const rng = createRng(103);
  for (let y = 0; y < WIN.bottom; y++) {
    for (let x = WIN.x0; x < WIN.x1; x++) {
      if (!inWindow(x, y)) continue;
      const halo = 1.25 - Math.hypot(x - MOON.x, y - MOON.y) / 80;
      r.set(x, y, dither(x, y, halo, P.sky, P.skyLight));
    }
  }
  for (let i = 0; i < 26; i++) {
    const x = WIN.x0 + Math.floor(rng.next() * (WIN.x1 - WIN.x0));
    const y = WIN.top + Math.floor(rng.next() * 70);
    if (inWindow(x, y)) r.set(x, y, P.star);
  }
  for (let y = -MOON.r; y <= MOON.r; y++) {
    for (let x = -MOON.r; x <= MOON.r; x++) {
      if (x * x + y * y > MOON.r * MOON.r) continue;
      const crater = (x + 5) ** 2 + (y - 3) ** 2 < 14 || (x - 6) ** 2 + (y + 5) ** 2 < 7;
      r.set(MOON.x + x, MOON.y + y, crater ? P.moonShade : P.moon);
    }
  }
  for (let x = WIN.x0; x < WIN.x1; x++) {
    const tower = x > 196 && x < 210;
    const top = tower ? 96 : 114 + Math.round(3 * Math.sin(x * 0.09));
    const merlon = tower && Math.floor(x / 3) % 2 === 0 ? 3 : 0;
    r.rect(x, top - merlon, 1, WIN.bottom - top + merlon, P.sky);
  }
  // 창살
  for (const x of [138, 180]) {
    for (let y = 0; y < WIN.bottom; y++) if (inWindow(x, y)) r.rect(x, y, 2, 1, P.frame);
  }
  r.rect(WIN.x0, 72, WIN.x1 - WIN.x0, 2, P.frame);
  r.rect(WIN.x0 - 8, WIN.bottom, WIN.x1 - WIN.x0 + 16, 4, P.frame);

  // 촛대
  r.rect(CANDLE.x - 1, CANDLE.y + 12, 3, FOOT_Y - CANDLE.y - 14, P.figure);
  r.rect(CANDLE.x - 7, FOOT_Y - 3, 15, 2, P.figure);
  r.rect(CANDLE.x - 5, CANDLE.y + 11, 11, 2, P.figure);
  r.rect(CANDLE.x - 1, CANDLE.y + 3, 3, 8, P.moonShade);
  if (candle) {
    r.rect(CANDLE.x - 1, CANDLE.y - 2, 3, 4, P.flame);
    r.rect(CANDLE.x, CANDLE.y - 5, 1, 3, P.flame);
    r.rect(CANDLE.x, CANDLE.y - 1, 1, 3, P.moon);
  } else {
    for (let i = 0; i < 12; i++) {
      r.set(CANDLE.x + Math.round(Math.sin(i * 0.7) * 1.5), CANDLE.y - i, P.moonShade);
    }
  }
  drawBed(r);
  return r;
}

/** 오른쪽 벽의 기둥 침대. 머리맡은 커튼에 가린다. */
function drawBed(r: Raster): void {
  const P = COUPLE_PAL;
  const x0 = 236;
  const x1 = COUPLE_W;
  // 침대 안쪽의 그늘과 뒤로 젖힌 휘장
  r.rect(x0 + 3, 62, x1 - x0, 62, P.wallDark);
  for (let x = 274; x < x1; x++) {
    const fold = Math.sin(x * 0.9);
    r.rect(x, 62, 1, 60, fold > 0.4 ? P.curtain : P.curtainDark);
  }
  // 지붕과 술
  r.rect(x0 - 3, 54, x1 - x0 + 3, 4, P.frame);
  for (let x = x0 - 2; x < x1; x++) {
    const drop = 6 + Math.round(2 * Math.abs(Math.sin((x - x0) * 0.26)));
    r.rect(x, 58, 1, drop, x % 4 === 0 ? P.curtainDark : P.curtain);
  }
  // 베개, 시트, 이불
  r.rect(271, 112, 26, 9, P.moonShade);
  r.rect(273, 110, 22, 2, P.moonShade);
  r.rect(x0 + 3, 120, x1 - x0, 6, P.moonShade);
  for (let x = x0 + 3; x < 268; x++) {
    const top = 117 + Math.round(Math.sin(x * 0.35));
    r.rect(x, top, 1, 30 - (top - 117), P.curtain);
    r.rect(x, top, 1, 2, P.curtainLight);
    if (x % 9 === 0) r.rect(x, top + 5, 1, 22, P.curtainDark);
  }
  r.rect(268, 126, x1 - 268, 21, P.curtainDark);
  // 침대 틀과 기둥
  r.rect(x0, 146, x1 - x0, 6, P.frame);
  r.rect(x0, 56, 4, FOOT_Y - 58, P.frame);
  r.rect(x0 - 1, 108, 6, 3, P.frame);
  r.rect(x0 - 1, FOOT_Y - 5, 6, 3, P.frame);
}

type Point = readonly [number, number];

function lerp(a: Point, b: Point, t: number): Point {
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
}

/** 발 가운데가 (0, 0)이고 오른쪽을 보는 좌표로 그린다. dir이 -1이면 왼쪽을 본다. */
class Pen {
  constructor(
    private readonly r: Raster,
    private readonly x: number,
    private readonly dir: 1 | -1,
    private readonly color: string,
  ) {}

  private dot(x: number, y: number): void {
    this.r.set(Math.round(this.x + x * this.dir), Math.round(FOOT_Y + y), this.color);
  }

  oval(cx: number, cy: number, rx: number, ry: number): void {
    for (let y = -Math.ceil(ry); y <= ry; y++) {
      for (let x = -Math.ceil(rx); x <= rx; x++) {
        if ((x / rx) ** 2 + (y / ry) ** 2 <= 1) this.dot(cx + x, cy + y);
      }
    }
  }

  poly(points: readonly Point[]): void {
    const ys = points.map((p) => p[1]);
    for (let y = Math.floor(Math.min(...ys)); y <= Math.max(...ys); y++) {
      const cuts: number[] = [];
      points.forEach((a, i) => {
        const b = points[(i + 1) % points.length]!;
        if (a[1] <= y !== b[1] <= y) cuts.push(a[0] + ((y - a[1]) / (b[1] - a[1])) * (b[0] - a[0]));
      });
      cuts.sort((a, b) => a - b);
      for (let i = 0; i + 1 < cuts.length; i += 2) {
        for (let x = Math.round(cuts[i]!); x <= Math.round(cuts[i + 1]!); x++) this.dot(x, y);
      }
    }
  }

  limb(points: readonly Point[], w: number): void {
    for (let i = 0; i + 1 < points.length; i++) {
      for (let s = 0; s <= 24; s++) {
        const [x, y] = lerp(points[i]!, points[i + 1]!, s / 24);
        this.oval(x, y, w, w);
      }
    }
  }
}

/** 군주: 뿔, 깃을 세운 망토, 긴 외투. */
function lord(p: Pen, e: number, sway: number): void {
  const hx = 1 + e;
  const hy = -77 + 2 * e;
  p.oval(hx, hy, 5.5, 7);
  p.poly([
    [hx - 5, hy - 3],
    [hx - 9, hy - 8],
    [hx - 11, hy - 17],
    [hx - 6, hy - 11],
    [hx, hy - 6],
  ]);
  p.poly([
    [hx + 5, hy - 3],
    [hx + 9, hy - 9],
    [hx + 9, hy - 18],
    [hx + 5, hy - 11],
    [hx, hy - 6],
  ]);
  p.poly([
    [-3, -72],
    [5, -72],
    [6, -62],
    [-5, -62],
  ]);
  p.poly([
    [-11, -63],
    [-10, -73],
    [-4, -66],
    [5, -67],
    [11, -62],
    [10, -44],
    [8, -26],
    [10, 0],
    [4, 0],
    [2, -20 * (1 - e)],
    [0, 0],
    [-19 - sway, 0],
    [-15, -34],
  ]);
}

function lordArm(p: Pen, e: number): void {
  p.limb([[6, -60], lerp([9, -47], [16, -53], e), lerp([9, -35], [25, -47], e)], 2.4);
}

/** 배우자: 틀어 올려 늘어뜨린 긴 머리, 긴 드레스. */
function spouse(p: Pen, e: number, sway: number): void {
  const hx = 1 + 3 * e;
  const hy = -70 + 3 * e;
  p.oval(hx, hy, 5, 6.5);
  p.oval(hx - 4, hy - 4, 4, 4);
  p.poly([
    [hx - 1, hy - 6],
    [hx - 7, hy - 3],
    [-9, -52],
    [-10 - sway, -38],
    [-4, -42],
    [-1, -60],
  ]);
  p.poly([
    [-2, -65],
    [3, -65],
    [4, -56],
    [-3, -56],
  ]);
  p.poly([
    [-7, -57],
    [0, -60],
    [6, -57],
    [7, -52],
    [5, -40],
    [9, -20],
    [13, 0],
    [-19 - sway, 0],
    [-11, -20],
    [-5, -40],
  ]);
}

function spouseArm(p: Pen, e: number): void {
  p.limb([[3, -55], lerp([6, -44], [12, -60], e), lerp([7, -33], [22, -64], e)], 1.8);
}

/** 두 그림자. 겹치면 한 덩어리가 되고, 창 쪽 가장자리에만 달빛이 걸린다. */
export function coupleFigures(pose: CouplePose): Raster {
  const P = COUPLE_PAL;
  const r = new Raster(COUPLE_W, COUPLE_H);
  const gap = 34 - 4 * pose.near - 15 * pose.embrace;
  const spread = 26 * (1 - pose.near);
  const sway = Math.round(2 * Math.sin(pose.near * Math.PI * 4));
  const left = Math.round(160 - gap / 2 - spread);
  const right = Math.round(160 + gap / 2 + spread);
  lord(new Pen(r, left, 1, P.figure), pose.embrace, sway);
  spouse(new Pen(r, right, -1, P.figure), pose.embrace, sway);
  // 팔은 따로 그려, 상대의 몸에 겹친 자리에 옅은 윤곽을 남긴다.
  const arms = [new Raster(COUPLE_W, COUPLE_H), new Raster(COUPLE_W, COUPLE_H)] as const;
  lordArm(new Pen(arms[0], left, 1, P.figure), pose.embrace);
  spouseArm(new Pen(arms[1], right, -1, P.figure), pose.embrace);
  for (const arm of arms) {
    for (let y = 1; y < COUPLE_H; y++) {
      for (let x = 0; x < COUPLE_W; x++) {
        if (!arm.is(x, y, P.figure)) continue;
        const edge = !arm.is(x, y - 1, P.figure) && r.is(x, y - 1, P.figure);
        r.set(x, y, edge ? P.fold : P.figure);
      }
    }
  }
  const empty = (x: number, y: number) => ![P.figure, P.rim, P.fold].some((c) => r.is(x, y, c));
  for (let y = 0; y < COUPLE_H; y++) {
    for (let x = 0; x < COUPLE_W; x++) {
      if (r.is(x, y, P.figure) && y < FOOT_Y - 1 && empty(x, y - 1)) r.set(x, y, P.rim);
    }
  }
  return r;
}

/** 양쪽 커튼. */
export function coupleCurtains(close: number): Raster {
  const P = COUPLE_PAL;
  const r = new Raster(COUPLE_W, COUPLE_H);
  const w = Math.round(30 + (COUPLE_W / 2 - 30) * close);
  for (let x = 0; x < w; x++) {
    // 닫힐수록 주름이 넓게 펴진다.
    const fold = Math.sin((x / w) * Math.PI * 9);
    const color = fold > 0.55 ? P.curtainLight : fold < -0.35 ? P.curtainDark : P.curtain;
    r.rect(x, 0, 1, COUPLE_H, color);
    r.rect(COUPLE_W - 1 - x, 0, 1, COUPLE_H, color);
  }
  return r;
}

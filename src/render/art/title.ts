import { createRng } from "@engine/rng";
import { LOGICAL_H, LOGICAL_W } from "@render/layout";
import { TITLE_PAL } from "@render/palette";
import { Raster, bayer, dither } from "./raster";

/** 타이틀 그림의 고정 시드. */
export const TITLE_SEED = 23;

const GROUND_Y = 300;

/** 성벽에 건 깃발 자리(깃대 꼭대기). */
export const TITLE_FLAGS: readonly { x: number; y: number }[] = [
  { x: 214, y: 176 },
  { x: 318, y: 132 },
  { x: 430, y: 182 },
];
export const FLAG_W = 12;
export const FLAG_H = 22;
export const FLAG_FRAMES = 3;

/** 무너진 성채의 윤곽 높이(위쪽 y). 탑, 무너진 벽, 부서진 꼭대기. */
function castleTop(x: number): number | null {
  const towers = [
    { x0: 196, x1: 232, top: 168, broken: false },
    { x0: 296, x1: 340, top: 124, broken: false },
    { x0: 412, x1: 448, top: 174, broken: true },
    { x0: 500, x1: 524, top: 214, broken: true },
  ];
  for (const t of towers) {
    if (x >= t.x0 && x < t.x1) {
      if (t.broken) return t.top + Math.abs(((x * 7) % 11) - 5) * 2;
      const merlon = Math.floor((x - t.x0) / 4) % 2 === 0 ? 0 : 4;
      return t.top + merlon;
    }
  }
  if (x >= 150 && x < 540) {
    // 무너진 성벽: 군데군데 이가 빠졌다.
    const gap = x > 350 && x < 396 ? 30 + Math.abs(((x * 5) % 13) - 6) * 3 : 0;
    const merlon = Math.floor(x / 5) % 2 === 0 ? 0 : 3;
    return 214 + merlon + gap;
  }
  return null;
}

export function titleBackdrop(): Raster {
  const P = TITLE_PAL;
  const r = new Raster(LOGICAL_W, LOGICAL_H);
  const rng = createRng(TITLE_SEED);

  for (let y = 0; y < LOGICAL_H; y++) {
    const t = y / GROUND_Y;
    for (let x = 0; x < LOGICAL_W; x++) {
      const c =
        t < 0.45
          ? dither(x, y, t / 0.45, P.sky0, P.sky1)
          : dither(x, y, Math.min(1, (t - 0.45) / 0.55), P.sky1, P.sky2);
      r.set(x, y, c);
    }
  }
  for (let i = 0; i < 90; i++) {
    const x = Math.floor(rng.next() * LOGICAL_W);
    const y = Math.floor(rng.next() * 150);
    r.set(x, y, P.star);
    if (rng.next() < 0.15) {
      r.set(x + 1, y, P.star);
      r.set(x, y + 1, P.star);
    }
  }
  // 달
  const mx = 510;
  const my = 64;
  for (let y = -22; y <= 22; y++) {
    for (let x = -22; x <= 22; x++) {
      const d = x * x + y * y;
      if (d > 22 * 22) continue;
      const shade = (x + 8) ** 2 + (y - 4) ** 2 < 140 && bayer(mx + x, my + y) < 0.5;
      r.set(mx + x, my + y, shade ? P.moonShade : P.moon);
    }
  }
  // 언덕
  for (let x = 0; x < LOGICAL_W; x++) {
    const h = 250 + Math.round(10 * Math.sin(x * 0.011 + 0.4) + 6 * Math.sin(x * 0.037));
    r.rect(x, h, 1, LOGICAL_H - h, P.hill);
  }
  // 성채 실루엣
  for (let x = 0; x < LOGICAL_W; x++) {
    const top = castleTop(x);
    if (top === null) continue;
    r.rect(x, top, 1, GROUND_Y - top, P.wall);
    r.set(x, top, P.wallEdge);
  }
  // 불 켜진 창
  const windows = [
    [210, 190],
    [222, 200],
    [312, 150],
    [324, 150],
    [318, 176],
    [428, 204],
    [250, 236],
    [470, 240],
  ] as const;
  for (const [x, y] of windows) {
    r.rect(x, y, 2, 4, P.window);
  }
  // 땅
  for (let y = GROUND_Y; y < LOGICAL_H; y++) {
    const t = (y - GROUND_Y) / (LOGICAL_H - GROUND_Y);
    for (let x = 0; x < LOGICAL_W; x++) r.set(x, y, dither(x, y, t, P.hill, P.ink));
  }
  // 깃대
  for (const f of TITLE_FLAGS) {
    r.rect(f.x, f.y - 4, 1, FLAG_H + 8, P.wallEdge);
  }
  return r;
}

/** 깃발 한 프레임. 바람에 천이 물결친다(frame 0..2). */
export function titleFlag(frame: number): Raster {
  const P = TITLE_PAL;
  const r = new Raster(FLAG_W, FLAG_H);
  for (let y = 0; y < FLAG_H; y++) {
    for (let x = 0; x < FLAG_W; x++) {
      const wave = Math.round(Math.sin((y + frame * 2) * 0.6) * (x / FLAG_W) * 1.6);
      const xx = x + wave;
      if (xx < 0 || xx >= FLAG_W) continue;
      // 아래쪽은 제비꼬리
      if (y > FLAG_H - 5 && Math.abs(x - FLAG_W / 2) < y - (FLAG_H - 5)) continue;
      const edge = x === 0 || x === FLAG_W - 1;
      r.set(xx, y, edge || (x + y + frame) % 5 === 0 ? P.bannerDark : P.banner);
    }
  }
  // 금색 문장(뿔 모양)
  const cx = FLAG_W / 2;
  for (const [x, y] of [
    [cx - 3, 6],
    [cx - 2, 7],
    [cx - 1, 8],
    [cx, 8],
    [cx + 1, 7],
    [cx + 2, 6],
    [cx - 1, 9],
    [cx, 9],
    [cx - 1, 10],
    [cx, 10],
  ] as const) {
    r.set(x, y, P.emblem);
  }
  r.set(cx - 1, 12, P.blood);
  r.set(cx, 12, P.blood);
  return r;
}

/** 낮게 깔린 안개 띠. 투명 바탕에 디더링으로 옅게 찍는다. 가로로 이어 붙일 수 있다. */
export function titleFog(): Raster {
  const P = TITLE_PAL;
  const h = 64;
  const r = new Raster(LOGICAL_W, h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < LOGICAL_W; x++) {
      const wave =
        0.5 +
        0.25 * Math.sin((x / LOGICAL_W) * Math.PI * 6) +
        0.2 * Math.sin((x / LOGICAL_W) * Math.PI * 10 + 1);
      const center = h * 0.55 + Math.sin((x / LOGICAL_W) * Math.PI * 4) * 6;
      const d = 1 - Math.abs(y - center) / (h * 0.5);
      const t = Math.max(0, d) * wave * 0.7;
      if (t > bayer(x, y)) r.set(x, y, P.fog);
    }
  }
  return r;
}

export const TITLE_FOG_Y = 262;

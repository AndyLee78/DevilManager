import type { Sprite, Texture } from "pixi.js";
import { createRng, type Rng } from "@engine/rng";
import { textureFromCanvas } from "@render/textureFromCanvas";
import {
  FIELD_BOTTOM,
  LANE_H,
  LOGICAL_H,
  LOGICAL_W,
  MID_X,
  TALL,
  TOP,
  type BoardLayout,
} from "@render/layout";
import { DUNGEON_PAL, FIELD_PAL, SIEGE_PAL } from "@render/palette";
import { Raster, bayer, dither } from "./raster";

/** defense는 siege를 좌우로 뒤집은 것이다: 성벽이 우리 뒤에 있다(T115). 연습에서 고르는 목록에는 없다. */
export type BackdropId = "field" | "dungeon" | "siege" | "defense";
export const BACKDROPS: readonly Exclude<BackdropId, "defense">[] = ["field", "dungeon", "siege"];

/** 흩뿌리는 무늬의 고정 시드. 같은 시드면 같은 그림이 나온다. */
export const BACKDROP_SEED: Record<BackdropId, number> = {
  field: 7,
  dungeon: 11,
  siege: 13,
  defense: 13,
};

const LANES = 7;

function laneTop(lane: number): number {
  return TOP + (lane - 1) * LANE_H;
}

function dashedMidLine(r: Raster, color: string): void {
  for (let y = TOP; y < FIELD_BOTTOM; y += 4) {
    r.rect(MID_X, y, 1, 2, color);
  }
}

/** 전장 아래 남는 띠를 바탕색으로 디더링해 어둡게 한다. */
function fadeBelowField(r: Raster, base: string, ink: string): void {
  const span = LOGICAL_H - FIELD_BOTTOM;
  for (let y = FIELD_BOTTOM; y < LOGICAL_H; y++) {
    const t = Math.min(1, ((y - FIELD_BOTTOM) / span) * 1.6);
    for (let x = 0; x < LOGICAL_W; x++) r.set(x, y, dither(x, y, t, base, ink));
  }
}

function drawField(rng: Rng): Raster {
  const P = FIELD_PAL;
  const r = new Raster(LOGICAL_W, LOGICAL_H);

  // 밤하늘: 위로 갈수록 어둡게 디더링.
  for (let y = 0; y < TOP; y++) {
    const t = y / TOP;
    for (let x = 0; x < LOGICAL_W; x++) {
      const c =
        t < 0.5 ? dither(x, y, t * 2, P.sky0, P.sky1) : dither(x, y, (t - 0.5) * 2, P.sky1, P.sky2);
      r.set(x, y, c);
    }
  }
  for (let i = 0; i < 40; i++) {
    r.set(Math.floor(rng.next() * LOGICAL_W), Math.floor(rng.next() * (TOP - 14)), P.star);
  }
  // 달
  const mx = 548;
  const my = 10;
  for (let y = -6; y <= 6; y++) {
    for (let x = -6; x <= 6; x++) {
      const d = x * x + y * y;
      if (d <= 30) r.set(mx + x, my + y, d > 20 && bayer(mx + x, my + y) < 0.5 ? P.sky2 : P.moon);
    }
  }

  // 먼 산 능선
  for (let x = 0; x < LOGICAL_W; x++) {
    const h = 9 + Math.round(5 * Math.sin(x * 0.027) + 3 * Math.sin(x * 0.071 + 1.3));
    r.rect(x, TOP - h, 1, h, P.ridge);
  }

  // 성 실루엣(왼쪽 언덕 위)
  const cx0 = 70;
  r.rect(cx0, TOP - 16, 84, 16, P.castle);
  for (let x = cx0; x < cx0 + 84; x += 6) r.rect(x, TOP - 19, 3, 3, P.castle);
  const towers = [
    { x: cx0 - 6, w: 12, h: 26 },
    { x: cx0 + 30, w: 14, h: 31 },
    { x: cx0 + 78, w: 12, h: 24 },
  ];
  for (const tw of towers) {
    r.rect(tw.x, TOP - tw.h, tw.w, tw.h, P.castle);
    for (let x = tw.x; x < tw.x + tw.w; x += 4) r.rect(x, TOP - tw.h - 2, 2, 2, P.castle);
    r.set(tw.x + Math.floor(tw.w / 2), TOP - tw.h + 6, P.window);
  }
  r.set(cx0 + 20, TOP - 9, P.window);
  r.set(cx0 + 58, TOP - 10, P.window);

  // 레인: 옅은 줄무늬로 나누고 풀을 흩뿌린다.
  for (let lane = 1; lane <= LANES; lane++) {
    const y0 = laneTop(lane);
    const base = lane % 2 === 1 ? P.grassA : P.grassB;
    r.rect(0, y0, LOGICAL_W, LANE_H, base);
    for (let y = y0; y < y0 + LANE_H; y++) {
      for (let x = 0; x < LOGICAL_W; x++) {
        if (((x + y) & 1) === 0 && rng.next() < 0.18) r.set(x, y, P.grassDot);
      }
    }
    for (let i = 0; i < 40; i++) {
      const x = Math.floor(rng.next() * LOGICAL_W);
      const y = y0 + 4 + Math.floor(rng.next() * (LANE_H - 8));
      r.rect(x, y, 1, 2, P.tuft);
      r.set(x + 2, y + 1, P.tuft);
    }
  }
  // 지평선 쪽 그림자
  for (let y = TOP; y < TOP + 6; y++) {
    const t = 1 - (y - TOP) / 6;
    for (let x = 0; x < LOGICAL_W; x++) {
      if (t > bayer(x, y)) r.set(x, y, P.grassDeep);
    }
  }

  dashedMidLine(r, P.line);
  fadeBelowField(r, P.grassDeep, P.ink);
  return r;
}

function drawDungeon(rng: Rng): Raster {
  const P = DUNGEON_PAL;
  const r = new Raster(LOGICAL_W, LOGICAL_H);
  const torches = [80, 240, 400, 560];

  // 벽: 엇갈린 벽돌
  const bw = 16;
  const bh = 6;
  for (let y = 0; y < TOP; y++) {
    const row = Math.floor(y / bh);
    const off = row % 2 === 0 ? 0 : bw / 2;
    for (let x = 0; x < LOGICAL_W; x++) {
      const inY = y % bh;
      const inX = (x + off) % bw;
      let c: string = P.wall;
      if (inY === bh - 1 || inX === 0) c = P.mortar;
      else if (inY === 0) c = P.wallHi;
      // 위쪽은 어둠에 묻힌다.
      const t = 1 - y / TOP;
      if (c !== P.mortar && t * 0.9 > bayer(x, y)) c = P.wallDark;
      r.set(x, y, c);
    }
  }

  // 바닥: 판석. 레인마다 옅은 줄무늬.
  const tw = 32;
  const th = LANE_H / 2;
  for (let lane = 1; lane <= LANES; lane++) {
    const y0 = laneTop(lane);
    const base = lane % 2 === 1 ? P.floorA : P.floorB;
    r.rect(0, y0, LOGICAL_W, LANE_H, base);
    for (let y = y0; y < y0 + LANE_H; y++) {
      const rowIdx = Math.floor((y - y0) / th);
      const off = (lane + rowIdx) % 2 === 0 ? 0 : tw / 2;
      for (let x = 0; x < LOGICAL_W; x++) {
        if ((y - y0) % th === 0 || (x + off) % tw === 0) r.set(x, y, P.floorEdge);
      }
    }
    for (let i = 0; i < 70; i++) {
      const x = Math.floor(rng.next() * LOGICAL_W);
      const y = y0 + 1 + Math.floor(rng.next() * (LANE_H - 2));
      r.set(x, y, P.floorHi);
    }
    // 금
    for (let i = 0; i < 3; i++) {
      let x = Math.floor(rng.next() * LOGICAL_W);
      let y = y0 + 3 + Math.floor(rng.next() * (LANE_H - 6));
      for (let s = 0; s < 6; s++) {
        r.set(x, y, P.floorEdge);
        x += 1;
        y += rng.next() < 0.5 ? 0 : rng.next() < 0.5 ? 1 : -1;
      }
    }
  }

  // 횃불 빛 웅덩이: 벽 횃불 아래로 번지는 빛.
  for (const tx of torches) {
    const cy = TOP + 4;
    const rx = 86;
    const ry = 50;
    for (let y = TOP; y < Math.min(FIELD_BOTTOM, cy + ry); y++) {
      for (let x = Math.max(0, tx - rx); x < Math.min(LOGICAL_W, tx + rx); x++) {
        const d = Math.sqrt(((x - tx) / rx) ** 2 + ((y - cy) / ry) ** 2);
        if (d >= 1) continue;
        const t = 1 - d;
        const th1 = bayer(x, y);
        // 줄눈은 어둡게 남겨 판석 모양을 살린다.
        if (r.is(x, y, P.floorEdge)) continue;
        if (t > 0.6 && (t - 0.6) * 1.6 > th1) r.set(x, y, P.glow2);
        else if (t * 1.15 > th1) r.set(x, y, P.glow1);
      }
    }
  }

  // 횃불: 쇠 받침과 불꽃
  for (const tx of torches) {
    r.rect(tx - 1, 20, 3, 8, P.iron);
    r.rect(tx - 3, 19, 7, 2, P.iron);
    r.rect(tx - 2, 13, 5, 6, P.flame);
    r.rect(tx - 1, 11, 3, 3, P.flame);
    r.rect(tx - 1, 15, 3, 3, P.flameHi);
    r.set(tx, 10, P.flameHi);
    // 벽에 비친 빛
    for (let y = 4; y < TOP; y++) {
      for (let x = tx - 18; x <= tx + 18; x++) {
        const d = Math.sqrt(((x - tx) / 18) ** 2 + ((y - 16) / 14) ** 2);
        if (d >= 1 || r.is(x, y, P.mortar)) continue;
        const isTorch = Math.abs(x - tx) <= 3 && y >= 9 && y <= 28;
        if (!isTorch && 1 - d > bayer(x, y) + 0.2) r.set(x, y, P.glow1);
      }
    }
  }

  // 가장자리의 어둠
  const edge = 72;
  for (let y = 0; y < FIELD_BOTTOM; y++) {
    for (let x = 0; x < edge; x++) {
      const t = 1 - x / edge;
      if (t * 1.1 > bayer(x, y)) r.set(x, y, P.ink);
      const xr = LOGICAL_W - 1 - x;
      if (t * 1.1 > bayer(xr, y)) r.set(xr, y, P.ink);
    }
  }

  dashedMidLine(r, P.line);
  fadeBelowField(r, P.floorEdge, P.ink);
  return r;
}

/** 성벽이 서는 오른쪽 띠의 왼쪽 끝. 적 후열 토큰(가운데 x 562, 반너비 40)의 바깥이다. */
const WALL_X = 604;

/** 엇갈린 돌 쌓기. 왼쪽 위에서 빛을 받는다. */
function stonework(r: Raster, x0: number, y0: number, w: number, h: number): void {
  const P = SIEGE_PAL;
  const bw = 12;
  const bh = 7;
  for (let y = y0; y < y0 + h; y++) {
    const off = Math.floor(y / bh) % 2 === 0 ? 0 : bw / 2;
    for (let x = x0; x < x0 + w; x++) {
      const inX = (x + off) % bw;
      const inY = y % bh;
      if (inY === 0 || inX === 0) r.set(x, y, P.mortar);
      else if (inY === 1) r.set(x, y, P.stoneHi);
      else r.set(x, y, bayer(x, y) < (x - x0) / w / 2 ? P.stoneDark : P.stone);
    }
  }
}

/** 공성: 짓밟힌 흙 위에서 적 뒤의 성벽과 성문을 마주 본다. */
function drawSiege(rng: Rng): Raster {
  const P = SIEGE_PAL;
  const r = new Raster(LOGICAL_W, LOGICAL_H);

  // 연기 낀 하늘
  for (let y = 0; y < TOP; y++) {
    const t = y / TOP;
    for (let x = 0; x < LOGICAL_W; x++) {
      const c =
        t < 0.5
          ? dither(x, y, t * 2, P.sky0, P.sky1)
          : dither(x, y, (t - 0.5) * 1.6, P.sky1, P.smoke);
      r.set(x, y, c);
    }
  }

  // 왼쪽 뒤의 아군 진지: 천막과 모닥불
  for (const [tx, h] of [
    [38, 13],
    [74, 17],
    [116, 12],
    [186, 15],
    [222, 11],
  ] as const) {
    for (let y = 0; y < h; y++) {
      const half = Math.round(((y + 1) / h) * h * 0.9);
      r.rect(tx - half, TOP - h + y, half * 2 + 1, 1, P.stone);
      r.rect(tx, TOP - h + y, half + 1, 1, P.stoneDark);
    }
    r.rect(tx, TOP - h - 4, 1, 4, P.iron);
  }
  for (const fx of [96, 152, 246]) {
    r.rect(fx - 1, TOP - 4, 4, 3, P.flame);
    r.rect(fx, TOP - 5, 2, 3, P.flameHi);
    r.rect(fx - 2, TOP - 1, 6, 1, P.wood);
    for (let k = 0; k < 24; k++) {
      const y = TOP - 7 - k;
      const x = fx + Math.round(3 * Math.sin(k * 0.35)) + Math.floor(k / 5);
      for (let d = 0; d <= Math.floor(k / 7) + 1; d++) {
        if (bayer(x + d, y) > k / 26) r.set(x + d, y, P.stoneDark);
      }
    }
  }

  // 흙바닥: 레인마다 옅은 줄무늬, 수레바퀴 자국과 돌
  for (let lane = 1; lane <= LANES; lane++) {
    const y0 = laneTop(lane);
    r.rect(0, y0, LOGICAL_W, LANE_H, lane % 2 === 1 ? P.mudA : P.mudB);
    for (let i = 0; i < 260; i++) {
      const x = Math.floor(rng.next() * LOGICAL_W);
      r.set(x, y0 + Math.floor(rng.next() * LANE_H), P.mudEdge);
    }
    for (let i = 0; i < 5; i++) {
      const x = Math.floor(rng.next() * (WALL_X - 60));
      const y = y0 + 6 + Math.floor(rng.next() * (LANE_H - 12));
      const len = 24 + Math.floor(rng.next() * 40);
      for (let k = 0; k < len; k += 2) {
        r.set(x + k, y, P.mudEdge);
        r.set(x + k + 1, y + 4, P.mudEdge);
      }
    }
    for (let i = 0; i < 6; i++) {
      const x = Math.floor(rng.next() * (WALL_X - 20));
      const y = y0 + 3 + Math.floor(rng.next() * (LANE_H - 6));
      r.rect(x, y, 2, 1, P.stoneDark);
    }
  }

  // 뒤쪽 성벽: 하늘 아래 오른쪽 절반. 탑 둘과 총안
  const back = 372;
  stonework(r, back, 14, LOGICAL_W - back, TOP - 14);
  for (let x = back; x < LOGICAL_W; x += 10) r.rect(x, 10, 6, 5, P.stone);
  for (const tx of [back - 10, 492]) {
    stonework(r, tx, 5, 30, TOP - 5);
    for (let x = tx - 2; x < tx + 32; x += 8) r.rect(x, 1, 5, 5, P.stone);
    r.rect(tx + 13, 14, 3, 7, P.ink);
  }

  // 오른쪽 성벽: 적 뒤로 전장 끝까지 내려온다. 왼쪽 끝이 총안이다
  stonework(r, WALL_X, 0, LOGICAL_W - WALL_X, FIELD_BOTTOM);
  for (let y = 0; y < FIELD_BOTTOM; y += 12) r.rect(WALL_X - 5, y, 6, 7, P.stone);
  for (let y = TOP; y < FIELD_BOTTOM; y++) {
    for (let x = WALL_X - 16; x < WALL_X; x++) {
      if (r.is(x, y, P.stone)) continue;
      if ((x - WALL_X + 16) / 18 > bayer(x, y)) r.set(x, y, P.mudEdge);
    }
  }

  // 성문: 가운데 레인. 나무 문에 쇠띠, 양옆에 횃불
  const gy = laneTop(4) - 10;
  const gh = LANE_H + 20;
  r.rect(WALL_X - 7, gy - 4, 44, gh + 8, P.stoneHi);
  r.rect(WALL_X - 5, gy - 2, 42, gh + 4, P.ink);
  for (let x = WALL_X - 3; x < LOGICAL_W; x++) {
    r.rect(x, gy, 1, gh, (x - WALL_X + 3) % 7 === 0 ? P.ink : P.wood);
  }
  for (const y of [gy + 8, gy + gh / 2 - 1, gy + gh - 11]) {
    r.rect(WALL_X - 3, y, LOGICAL_W, 3, P.iron);
    for (let x = WALL_X; x < LOGICAL_W; x += 7) r.set(x, y + 1, P.stoneHi);
  }
  for (const y of [gy - 14, gy + gh + 14]) {
    const x = WALL_X + 12;
    r.rect(x - 1, y, 3, 6, P.iron);
    r.rect(x - 2, y - 5, 5, 5, P.flame);
    r.rect(x - 1, y - 7, 3, 5, P.flame);
    r.rect(x - 1, y - 3, 3, 3, P.flameHi);
  }

  dashedMidLine(r, P.line);
  fadeBelowField(r, P.mudEdge, P.ink);
  return r;
}

function mirrored(src: Raster): Raster {
  const out = new Raster(src.width, src.height);
  for (let y = 0; y < src.height; y++) {
    for (let x = 0; x < src.width; x++) {
      const from = (y * src.width + x) * 4;
      const to = (y * src.width + src.width - 1 - x) * 4;
      out.data.set(src.data.subarray(from, from + 4), to);
    }
  }
  return out;
}

const DRAW: Record<BackdropId, (rng: Rng) => Raster> = {
  field: drawField,
  dungeon: drawDungeon,
  siege: drawSiege,
  defense: (rng) => mirrored(drawSiege(rng)),
};

const rasterCache = new Map<BackdropId, Raster>();

/** 배경 픽셀(순수). 같은 id면 같은 그림이다. */
export function bakeBackdropRaster(id: BackdropId): Raster {
  const hit = rasterCache.get(id);
  if (hit !== undefined) return hit;
  const rng = createRng(BACKDROP_SEED[id]);
  const raster = DRAW[id](rng);
  rasterCache.set(id, raster);
  return raster;
}

/** 세로 전장이 넓은 그림의 어디서부터 보이는가. 공성은 성벽이 끝에 걸리게 한쪽으로 민다. */
const TALL_FROM_X: Record<BackdropId, number> = {
  field: 40,
  dungeon: 140,
  siege: 250,
  defense: 30,
};

const tallCache = new Map<BackdropId, Raster>();

/** 세로 전장의 배경(T165): 넓은 그림에서 폭만큼 떼고, 레인마다 줄을 늘린다. 가운데 줄은 다시 긋는다. */
export function bakeTallBackdropRaster(id: BackdropId): Raster {
  const hit = tallCache.get(id);
  if (hit !== undefined) return hit;
  const src = bakeBackdropRaster(id);
  const { w, h, laneH, midX } = TALL;
  const out = new Raster(w, h);
  const bottom = TOP + LANES * laneH;
  // 넓은 그림의 가운데 줄은 바로 옆 픽셀로 지운다. 뒤집은 그림은 한 칸 왼쪽에 있다.
  const oldMid = id === "defense" ? LOGICAL_W - 1 - MID_X : MID_X;
  for (let y = 0; y < h; y++) {
    const inField = y - TOP;
    const sy =
      y < TOP
        ? y
        : y < bottom
          ? TOP +
            Math.floor(inField / laneH) * LANE_H +
            Math.floor(((inField % laneH) * LANE_H) / laneH)
          : FIELD_BOTTOM + Math.floor(((y - bottom) * (LOGICAL_H - FIELD_BOTTOM)) / (h - bottom));
    for (let x = 0; x < w; x++) {
      const sx = TALL_FROM_X[id] + x;
      const from = (sy * src.width + (sx === oldMid ? sx - 2 : sx)) * 4;
      out.data.set(src.data.subarray(from, from + 4), (y * w + x) * 4);
    }
  }
  const at = (TOP * src.width + oldMid) * 4;
  const line = src.data.subarray(at, at + 4);
  for (let y = TOP; y < bottom; y++) {
    if ((y - TOP) % 4 < 2) out.data.set(line, (y * w + midX) * 4);
  }
  tallCache.set(id, out);
  return out;
}

/** 넓은 그림의 한 점이 그 전장의 그림에서 서는 자리. 배경에 맞춰 빛을 얹을 때 쓴다. */
export function backdropPoint(
  id: BackdropId,
  layout: BoardLayout,
  x: number,
  y: number,
): { x: number; y: number } {
  if (layout.id === "wide") return { x, y };
  return {
    x: x - TALL_FROM_X[id],
    y: y < TOP ? y : TOP + ((y - TOP) * layout.laneH) / LANE_H,
  };
}

export function bakeBackdropCanvas(
  id: BackdropId,
  layout: BoardLayout["id"] = "wide",
): HTMLCanvasElement {
  return (layout === "tall" ? bakeTallBackdropRaster(id) : bakeBackdropRaster(id)).toCanvas();
}

/** 이미 만든 배경 스프라이트의 그림을 바꾼다. 텍스처는 화면마다 따로 갖는다. */
export function setBackdropTexture(
  sprite: Sprite,
  textures: Map<string, Texture>,
  id: BackdropId,
  layout: BoardLayout["id"] = "wide",
): void {
  const key = `__backdrop:${layout}:${id}`;
  let texture = textures.get(key);
  if (texture === undefined) {
    texture = textureFromCanvas(bakeBackdropCanvas(id, layout));
    textures.set(key, texture);
  }
  sprite.texture = texture;
}

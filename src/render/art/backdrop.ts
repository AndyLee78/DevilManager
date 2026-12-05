import type { Sprite, Texture } from "pixi.js";
import { createRng, type Rng } from "@engine/rng";
import { textureFromCanvas } from "@render/textureFromCanvas";
import { FIELD_BOTTOM, LANE_H, LOGICAL_H, LOGICAL_W, MID_X, TOP } from "@render/layout";
import { DUNGEON_PAL, FIELD_PAL } from "@render/palette";
import { Raster, bayer, dither } from "./raster";

export type BackdropId = "field" | "dungeon";
export const BACKDROPS: readonly BackdropId[] = ["field", "dungeon"];

/** 흩뿌리는 무늬의 고정 시드. 같은 시드면 같은 그림이 나온다. */
export const BACKDROP_SEED: Record<BackdropId, number> = { field: 7, dungeon: 11 };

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

const rasterCache = new Map<BackdropId, Raster>();

/** 배경 픽셀(순수). 같은 id면 같은 그림이다. */
export function bakeBackdropRaster(id: BackdropId): Raster {
  const hit = rasterCache.get(id);
  if (hit !== undefined) return hit;
  const rng = createRng(BACKDROP_SEED[id]);
  const raster = id === "field" ? drawField(rng) : drawDungeon(rng);
  rasterCache.set(id, raster);
  return raster;
}

export function bakeBackdropCanvas(id: BackdropId): HTMLCanvasElement {
  return bakeBackdropRaster(id).toCanvas();
}

/** 이미 만든 배경 스프라이트의 그림을 바꾼다. 텍스처는 화면마다 따로 갖는다. */
export function setBackdropTexture(
  sprite: Sprite,
  textures: Map<string, Texture>,
  id: BackdropId,
): void {
  const key = `__backdrop:${id}`;
  let texture = textures.get(key);
  if (texture === undefined) {
    texture = textureFromCanvas(bakeBackdropCanvas(id));
    textures.set(key, texture);
  }
  sprite.texture = texture;
}

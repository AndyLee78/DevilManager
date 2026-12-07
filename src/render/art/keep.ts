import type { KeepView } from "@game/keepView";
import { Raster, bayer, dither } from "./raster";

/**
 * 거점 그림(6단계 K2): 밤의 본거지 성채를 내려다본다. 기준: 기획서 24.1·24.1.1절, 작업 지시서 거점화면 K2.
 * 내부 해상도 640×360 한 장을 굽는다. 같은 KeepView면 같은 그림이다.
 *
 * 장소 표지(keep.json의 백분율 좌표)는 아래 건물 자리에 맞춘다. 건물 좌표는 그림 상수이고 계수가 아니다.
 * - 망루(왼쪽 뒤), 왕좌의 방(가운데 큰 탑), 마계 제단(오른쪽 바위산 꼭대기)
 * - 병영과 연병장(왼쪽), 참모실(가운데 오른쪽), 내궁과 서재(오른쪽)
 * - 성문(앞 성벽 가운데), 성 아래 장터(성벽 밖 왼쪽 아래)
 * 왼쪽 가장자리는 가신 초상(K3)이 설 자리라 산과 절벽만 둔다.
 */

export const KEEP_W = 640;
export const KEEP_H = 360;

/** 밤의 팔레트. 강조는 금과 홍색만(24.1.1절). 계절은 땅과 지붕의 눈만 바꾼다. */
const P = {
  sky0: "#0c0a16",
  sky1: "#140f22",
  sky2: "#1e1630",
  star: "#9d927e",
  moon: "#cfc4a8",
  moonShade: "#9a8458",
  mtn: "#120e1a",
  mtnLit: "#221b30",
  stone0: "#0e0b14",
  stone1: "#1f1829",
  stone2: "#342a42",
  stone3: "#54476a",
  roof: "#341620",
  roofLit: "#56242e",
  wood: "#3a2618",
  woodLit: "#5e4026",
  window: "#e0703a",
  gold: "#e8b84a",
  blood: "#c2383a",
  violet: "#7a52a8",
  violetHot: "#b08ad8",
  banner: "#4a2260",
  path: "#2a2030",
  snow: "#8a8ca8",
} as const;

/** 계절별 땅 두 색(밝음은 디더링). 0 봄, 1 여름, 2 가을, 3 겨울. 겨울 밤의 눈은 푸른 회색이다. */
const GROUND: readonly (readonly [string, string])[] = [
  ["#161c16", "#222c1e"],
  ["#14200f", "#1f3018"],
  ["#201610", "#33241a"],
  ["#4a4c66", "#6a6c88"],
];

const WALL_BACK_Y = 108;
const WALL_FRONT_Y = 240;
const WALL_X0 = 150;
const WALL_X1 = 610;
const GATE_X = 371;

function rng(seed: number): () => number {
  let s = seed >>> 0 || 1;
  return () => {
    s ^= s << 13;
    s >>>= 0;
    s ^= s >>> 17;
    s ^= s << 5;
    s >>>= 0;
    return s / 4294967296;
  };
}

/** 위가 밝은 돌 덩어리: 맨 윗줄 밝음, 왼쪽 가장자리 어두움. */
function block(r: Raster, x: number, y: number, w: number, h: number): void {
  for (let yy = y; yy < y + h; yy++) {
    for (let xx = x; xx < x + w; xx++) {
      const edge = yy === y ? P.stone3 : xx === x ? P.stone0 : null;
      // 벽돌 줄눈: 4줄마다 가로, 엇갈려 세로.
      const joint = (yy - y) % 4 === 3 || (xx + ((yy - y) >> 2) * 3) % 8 === 0;
      r.set(xx, yy, edge ?? (joint ? P.stone1 : dither(xx, yy, 0.35, P.stone1, P.stone2)));
    }
  }
}

/** 톱니 성가퀴. top은 성가퀴 위 y. */
function crenels(r: Raster, x0: number, x1: number, top: number, snow: boolean): void {
  for (let x = x0; x < x1; x++) {
    if (Math.floor((x - x0) / 4) % 2 === 0) {
      r.rect(x, top, 1, 3, P.stone2);
      r.set(x, top, snow ? P.snow : P.stone3);
    }
  }
}

/** 박공 지붕(삼각). 바닥 y와 너비, 높이. 겨울에는 꼭대기 줄에 눈. */
function roof(r: Raster, x: number, baseY: number, w: number, h: number, snow: boolean): void {
  for (let j = 0; j < h; j++) {
    const y = baseY - h + j;
    const half = Math.round(((j + 1) / h) * (w / 2));
    const cx = x + w / 2;
    for (let xx = Math.floor(cx - half); xx < Math.ceil(cx + half); xx++) {
      const lit = xx < cx;
      let c: string = lit ? P.roofLit : P.roof;
      if (snow && (j === 0 || (j === 1 && (xx & 1) === 0))) c = P.snow;
      r.set(xx, y, c);
    }
  }
}

/** 뾰족 지붕(탑 고깔). */
function spire(r: Raster, cx: number, baseY: number, w: number, h: number, snow: boolean): void {
  for (let j = 0; j < h; j++) {
    const y = baseY - h + j;
    const half = Math.max(0, Math.round(((j + 1) / h) * (w / 2)));
    for (let xx = cx - half; xx < cx + half; xx++) {
      r.set(xx, y, snow && j < 2 ? P.snow : xx < cx ? P.roofLit : P.roof);
    }
  }
}

/** 불 켜진 창(위 한 줄은 금). */
function lit(r: Raster, x: number, y: number, w: number, h: number): void {
  r.rect(x, y, w, h, P.window);
  r.rect(x, y, w, 1, P.gold);
}

function torch(r: Raster, x: number, y: number): void {
  r.rect(x, y, 1, 4, P.wood);
  r.set(x, y - 1, P.window);
  r.set(x, y - 2, P.gold);
  r.set(x - 1, y - 1, P.blood);
  r.set(x + 1, y - 1, P.blood);
}

/** 비계: 나무 기둥과 가로대를 공사 자리 위에 얹는다. */
function scaffold(r: Raster, x: number, y: number, w: number, h: number): void {
  for (let xx = x; xx <= x + w; xx += 6) r.rect(xx, y, 1, h, P.woodLit);
  for (let yy = y; yy <= y + h; yy += 7) r.rect(x, yy, w + 1, 1, P.wood);
  for (let i = 0; i < Math.min(w, h); i += 2) r.set(x + i, y + h - i, P.woodLit);
}

function sky(r: Raster): void {
  for (let y = 0; y < 150; y++) {
    const t = y / 150;
    for (let x = 0; x < KEEP_W; x++) {
      r.set(
        x,
        y,
        t < 0.5
          ? dither(x, y, t / 0.5, P.sky0, P.sky1)
          : dither(x, y, (t - 0.5) / 0.5, P.sky1, P.sky2),
      );
    }
  }
  const rand = rng(7);
  for (let i = 0; i < 80; i++) {
    const x = Math.floor(rand() * KEEP_W);
    const y = Math.floor(rand() * 96);
    r.set(x, y, P.star);
  }
  // 달: 왼쪽 위(가신 초상 뒤쪽 하늘).
  const mx = 96;
  const my = 38;
  for (let y = -12; y <= 12; y++) {
    for (let x = -12; x <= 12; x++) {
      if (x * x + y * y > 144) continue;
      const shade = (x - 5) * (x - 5) + (y + 3) * (y + 3) < 100;
      r.set(mx + x, my + y, shade ? P.moonShade : P.moon);
    }
  }
}

/** 먼 산 윤곽. 왼쪽은 높은 절벽(초상 자리). 겨울에는 봉우리에 눈. */
function mountains(r: Raster, winter: boolean): void {
  for (let x = 0; x < KEEP_W; x++) {
    const left = Math.max(0, 1 - x / 170);
    const wave = Math.sin(x / 37) * 10 + Math.sin(x / 13 + 1) * 4;
    const top = Math.round(104 - left * 60 + wave);
    for (let y = top; y < 150; y++) {
      const peak = y - top < 3;
      r.set(x, y, peak ? (winter ? P.snow : P.mtnLit) : dither(x, y, 0.2, P.mtn, P.mtnLit));
    }
  }
}

function ground(r: Raster, season: number): void {
  const [a, b] = GROUND[season] ?? GROUND[0]!;
  for (let y = 118; y < KEEP_H; y++) {
    for (let x = 0; x < KEEP_W; x++) {
      // 위쪽(성 안 언덕)은 어둡게, 앞쪽 비탈은 조금 밝게.
      const t = Math.min(1, Math.max(0, (y - 140) / 220)) * 0.6 + 0.15;
      r.set(x, y, t > bayer(x, y) ? b : a);
    }
  }
  // 성 아래 길: 성문에서 아래로 넓어진다.
  for (let y = WALL_FRONT_Y + 14; y < KEEP_H; y++) {
    const half = 8 + (y - WALL_FRONT_Y) * 0.25;
    for (let x = Math.floor(GATE_X - half); x < GATE_X + half; x++) {
      if (dither(x, y, 0.75, "a", "b") === "b") r.set(x, y, P.path);
    }
  }
}

/** 마계 제단: 오른쪽 뒤 바위산 꼭대기의 돌기둥과 보라 불. */
function altar(r: Raster, snow: boolean): void {
  for (let y = 46; y < 124; y++) {
    // 바위 가장자리를 들쭉날쭉하게.
    const jag = Math.abs(((y * 7) % 11) - 5) * 0.8;
    const left = 552 - (18 + (y - 46) * 0.55) - jag;
    const right = 552 + 18 + (y - 46) * 0.62 + jag * 0.6;
    for (let x = Math.floor(left); x < right; x++) {
      const edge = x < left + 2;
      const crack = (x * 3 + y * 5) % 23 === 0;
      r.set(x, y, edge ? P.stone2 : crack ? P.stone2 : dither(x, y, 0.3, P.stone0, P.stone1));
    }
  }
  r.rect(530, 44, 44, 3, snow ? P.snow : P.stone3);
  for (const px of [534, 546, 558, 568]) {
    r.rect(px, 30, 3, 14, P.stone2);
    r.set(px, 30, P.stone3);
  }
  // 보라 불꽃
  for (let j = 0; j < 12; j++) {
    const w = Math.max(1, 5 - Math.abs(j - 7) * 0.6);
    for (let x = Math.floor(551 - w); x < 551 + w; x++) {
      r.set(x, 30 + j, j < 4 ? P.violetHot : (x + j) % 3 === 0 ? P.violetHot : P.violet);
    }
  }
}

/** 성 안마당: 돌판 바닥. 겨울에는 군데군데 눈. */
function courtyard(r: Raster, snow: boolean): void {
  for (let y = 118; y < WALL_FRONT_Y + 10; y++) {
    for (let x = WALL_X0; x < WALL_X1; x++) {
      // 큰 돌판: 12줄마다 가로 줄눈, 엇갈린 세로 줄눈. 성문에서 왕좌의 방까지 길.
      const joint = y % 12 === 0 || (x + Math.floor(y / 12) * 9) % 18 === 0;
      const road = Math.abs(x - GATE_X) < 10;
      let c: string = road
        ? dither(x, y, 0.6, P.stone1, P.path)
        : joint
          ? P.stone1
          : dither(x, y, 0.15, P.path, P.stone1);
      if (snow && !joint && !road && dither(x, y, 0.3, "a", "b") === "b") c = P.snow;
      r.set(x, y, c);
    }
  }
}

/** 옆 성벽: 뒤 성벽과 앞 성벽을 잇는다. */
function sideWalls(r: Raster, snow: boolean): void {
  for (const x of [WALL_X0 - 4, WALL_X1 - 4]) {
    block(r, x, 112, 8, WALL_FRONT_Y - 108);
    for (let y = 112; y < WALL_FRONT_Y; y += 8) r.set(x + 3, y, snow ? P.snow : P.stone3);
  }
}

function backWall(r: Raster, tier: number, snow: boolean): void {
  const top = WALL_BACK_Y - tier * 2;
  block(r, WALL_X0, top, WALL_X1 - WALL_X0, 124 - top);
  crenels(r, WALL_X0, WALL_X1, top - 3, snow);
}

/** 망루: 왼쪽 뒤 모서리의 가는 탑. 꼭대기 창에 불. */
function watchtower(r: Raster, snow: boolean): void {
  block(r, 194, 18, 22, 106);
  spire(r, 205, 18, 26, 12, snow);
  lit(r, 202, 26, 5, 6);
  lit(r, 202, 88, 4, 5);
}

/** 왕좌의 방: 가운데 큰 탑과 넓은 홀. 홀의 아치 창이 홍색으로 빛난다. */
function throne(r: Raster, snow: boolean): void {
  block(r, 322, 56, 100, 72);
  roof(r, 322, 56, 100, 10, snow);
  block(r, 352, 18, 38, 40);
  spire(r, 371, 18, 44, 14, snow);
  lit(r, 368, 26, 6, 8);
  // 아치 창
  for (let y = 92; y < 112; y++) {
    const half = y < 96 ? Math.round(Math.sqrt(16 - (96 - y) * (96 - y))) + 3 : 7;
    for (let x = GATE_X - half; x < GATE_X + half; x++) r.set(x, y, P.blood);
  }
  r.rect(GATE_X - 7, 111, 14, 1, P.gold);
  r.rect(GATE_X - 1, 100, 2, 11, P.gold);
  lit(r, 332, 98, 4, 6);
  lit(r, 408, 98, 4, 6);
}

/** 참모실: 홀 오른쪽 아래의 작은 회관. */
function staffHall(r: Raster, snow: boolean): void {
  block(r, 436, 132, 54, 26);
  roof(r, 434, 132, 58, 10, snow);
  lit(r, 444, 142, 4, 5);
  lit(r, 478, 142, 4, 5);
}

/** 내궁: 저택 등급만큼 넓어지고 등불이 는다. 가정교사 수만큼 서재 창. */
function inner(r: Raster, manor: number, tutors: number, snow: boolean): void {
  const w = 40 + manor * 12;
  const x = 596 - w;
  block(r, x, 172, w, 32);
  roof(r, x - 2, 172, w + 4, 12, snow);
  for (let i = 0; i < manor; i++) {
    const lx = x + 6 + Math.round(((w - 12) * i) / Math.max(1, manor - 1 || 1));
    r.rect(lx, 174, 1, 3, P.wood);
    r.rect(lx - 1, 177, 3, 3, P.gold);
  }
  lit(r, x + 8, 188, 5, 6);
  lit(r, x + w - 13, 188, 5, 6);
  if (tutors > 0) {
    const ax = x - 24;
    block(r, ax, 182, 20, 22);
    roof(r, ax - 1, 182, 22, 7, snow);
    for (let i = 0; i < tutors; i++) lit(r, ax + 3 + i * 6, 190, 3, 4);
  }
}

/** 병영: 등급만큼 긴 막사. 막사 자리는 그림 상수. */
const BARRACKS_SLOTS: readonly (readonly [number, number])[] = [
  [182, 146],
  [232, 146],
  [278, 146],
  [182, 172],
  [232, 172],
];

function barracks(r: Raster, level: number, snow: boolean): void {
  for (let i = 0; i < Math.min(level, BARRACKS_SLOTS.length); i++) {
    const [x, y] = BARRACKS_SLOTS[i]!;
    block(r, x, y, 42, 14);
    roof(r, x - 1, y, 44, 7, snow);
    r.rect(x + 18, y + 6, 5, 8, P.stone0);
    lit(r, x + 6, y + 5, 3, 3);
    lit(r, x + 33, y + 5, 3, 3);
  }
}

/** 연병장: 흙 마당과 훈련 시설 수만큼의 허수아비. */
function trainingYard(r: Raster, count: number): void {
  for (let y = 200; y < 232; y++) {
    for (let x = 190; x < 306; x++) r.set(x, y, dither(x, y, 0.5, P.path, P.wood));
  }
  for (let i = 0; i < count; i++) {
    const x = 200 + i * 22;
    r.rect(x, 210, 1, 16, P.woodLit);
    r.rect(x - 4, 214, 9, 1, P.woodLit);
    r.rect(x - 1, 206, 3, 4, P.wood);
    r.set(x, 207, P.blood);
  }
}

/** 앞 성벽과 성문. 성벽 단계가 오를수록 높고, 2단계부터 중간 탑이 선다. 원정 중이면 깃발이 내려간다. */
function frontWall(r: Raster, tier: number, away: boolean, snow: boolean): void {
  const top = WALL_FRONT_Y - tier * 3;
  block(r, WALL_X0, top, WALL_X1 - WALL_X0, 256 - top);
  crenels(r, WALL_X0, WALL_X1, top - 3, snow);
  // 모서리 탑
  const ttop = top - 12 - tier * 2;
  for (const tx of [WALL_X0 - 6, WALL_X1 - 12]) {
    block(r, tx, ttop, 18, 256 - ttop);
    crenels(r, tx, tx + 18, ttop - 3, snow);
  }
  if (tier >= 2) {
    for (const tx of [262, 474]) {
      block(r, tx, ttop + 4, 14, 256 - ttop - 4);
      crenels(r, tx, tx + 14, ttop + 1, snow);
    }
  }
  // 성문 탑과 아치
  const gtop = top - 14;
  block(r, GATE_X - 26, gtop, 52, 256 - gtop);
  crenels(r, GATE_X - 26, GATE_X + 26, gtop - 3, snow);
  for (let y = top + 2; y < 256; y++) {
    const half = y < top + 8 ? Math.round(Math.sqrt(Math.max(0, 64 - (top + 8 - y) ** 2))) + 2 : 10;
    for (let x = GATE_X - half; x < GATE_X + half; x++) {
      r.set(x, y, (x - GATE_X) % 3 === 0 || (y - top) % 4 === 0 ? P.stone2 : P.stone0);
    }
  }
  torch(r, GATE_X - 30, top + 6);
  torch(r, GATE_X + 30, top + 6);
  // 깃대와 깃발
  const poleTop = gtop - 26;
  r.rect(GATE_X, poleTop, 1, 26, P.woodLit);
  r.set(GATE_X, poleTop - 1, P.gold);
  if (away) {
    r.rect(GATE_X - 2, gtop - 5, 5, 4, P.banner);
  } else {
    r.rect(GATE_X + 1, poleTop + 1, 12, 14, P.banner);
    r.rect(GATE_X + 5, poleTop + 5, 4, 5, P.gold);
    r.set(GATE_X + 6, poleTop + 7, P.blood);
  }
}

/** 성 아래 장터: 성벽 밖 왼쪽 아래의 천막과 횃불. */
function market(r: Raster, snow: boolean): void {
  const tents: readonly (readonly [number, number])[] = [
    [196, 298],
    [226, 306],
    [262, 300],
    [294, 308],
  ];
  for (const [x, y] of tents) {
    r.rect(x, y, 24, 12, P.wood);
    for (let j = 0; j < 7; j++) {
      for (let i = -j - 2; i < 26 + j - (j > 0 ? j : 0); i++) {
        const xx = x + i;
        const c =
          snow && j === 0 ? P.snow : Math.floor((xx - x) / 4) % 2 === 0 ? P.roofLit : P.roof;
        r.set(xx, y - 7 + j, c);
      }
    }
    lit(r, x + 9, y + 4, 6, 3);
  }
  torch(r, 190, 316);
  torch(r, 324, 318);
  // 상자
  for (const [x, y] of [
    [214, 322],
    [282, 324],
  ] as const) {
    r.rect(x, y, 7, 5, P.woodLit);
    r.rect(x, y + 2, 7, 1, P.wood);
  }
}

/** 공사 자리(그림 상수). 병영은 다음 막사 자리. */
function buildingArea(v: KeepView): [number, number, number, number] | null {
  switch (v.building) {
    case "training":
      return [190, 200, 116, 32];
    case "barracks": {
      const [x, y] = BARRACKS_SLOTS[Math.min(v.barracks, BARRACKS_SLOTS.length - 1)]!;
      return [x - 2, y - 8, 46, 22];
    }
    case "wall":
      return [430, WALL_FRONT_Y - v.wall * 3 - 4, 80, 20];
    case "manor":
      return [596 - (40 + v.manor * 12) - 2, 160, 44 + v.manor * 12, 44];
    case "tutor": {
      const x = 596 - (40 + v.manor * 12) - 26;
      return [x, 176, 24, 28];
    }
    case null:
      return null;
  }
}

export function bakeKeep(v: KeepView): Raster {
  const r = new Raster(KEEP_W, KEEP_H);
  const snow = v.season === 3;
  sky(r);
  mountains(r, snow);
  altar(r, snow);
  ground(r, v.season);
  courtyard(r, snow);
  backWall(r, v.wall, snow);
  sideWalls(r, snow);
  watchtower(r, snow);
  throne(r, snow);
  barracks(r, v.barracks, snow);
  staffHall(r, snow);
  inner(r, v.manor, v.tutors, snow);
  trainingYard(r, v.training);
  frontWall(r, v.wall, v.away, snow);
  market(r, snow);
  const area = buildingArea(v);
  if (area !== null) scaffold(r, ...area);
  return r;
}
